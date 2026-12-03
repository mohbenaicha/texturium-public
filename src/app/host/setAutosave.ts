import type { BrushTileRecord, LayerValues, ProjectionSession, Result } from '../../projection/engine';
import { createDebouncedSaver } from '../../projects/autosave/debouncedSaver';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { StoreResult } from '../../projects/storeError';

type Edit =
  | { kind: 'layers'; setId: string; layerValues: LayerValues }
  | { kind: 'angle'; setId: string; maxAngleDeg: number }
  | { kind: 'tile'; setId: string; tile: BrushTileRecord };

interface SetAutosaveDeps {
  store: Pick<ProjectStore, 'saveLayerValues' | 'saveMaxAngle' | 'saveBrushTiles'>;
  onFull: () => void; // the disk is full or unavailable: the app shows the quota warning
  delayMs?: number;
}

export interface SetAutosave {
  /** Reads the engine's state and queues what changed; the engine failure, if any, is returned and nothing is queued. */
  noteEdited(setId: string, session: Pick<ProjectionSession, 'exportState'>): Result<void>;
  flush(): Promise<StoreResult<void>>;
  /** Call after a flush has settled: what is still waiting is dropped. */
  dispose(): void;
}

// Mode R30, R32: layer values and changed brush tiles of the open set go to the store at most every 1.5 s, and at once on flush.
export function createSetAutosave({ store, onFull, delayMs }: SetAutosaveDeps): SetAutosave {
  const saver = createDebouncedSaver<Edit>({
    ...(delayMs === undefined ? {} : { delayMs }),
    onFailure: (error) => {
      if (error.code === 'quota-exceeded' || error.code === 'storage-unavailable') onFull();
    },
    async write(entries) {
      const tilesBySet = new Map<string, BrushTileRecord[]>();
      for (const { value } of entries) {
        if (value.kind === 'layers') {
          const saved = await store.saveLayerValues(value.setId, value.layerValues);
          if (!saved.ok) return saved;
        } else if (value.kind === 'angle') {
          const saved = await store.saveMaxAngle(value.setId, value.maxAngleDeg);
          if (!saved.ok) return saved;
        } else {
          const tiles = tilesBySet.get(value.setId);
          if (tiles) tiles.push(value.tile);
          else tilesBySet.set(value.setId, [value.tile]);
        }
      }
      for (const [setId, tiles] of tilesBySet) {
        const saved = await store.saveBrushTiles(setId, tiles);
        if (!saved.ok) return saved;
      }
      return { ok: true, value: undefined };
    },
  });

  return {
    noteEdited(setId, session) {
      const exported = session.exportState();
      if (!exported.ok) return exported;
      saver.queue(`layers:${setId}`, { kind: 'layers', setId, layerValues: exported.value.layerValues });
      if (exported.value.maxAngleDeg !== undefined) saver.queue(`angle:${setId}`, { kind: 'angle', setId, maxAngleDeg: exported.value.maxAngleDeg });
      for (const tile of exported.value.changedBrushTiles) saver.queue(`tile:${setId}:${tile.layerIndex}.${tile.tx}.${tile.ty}`, { kind: 'tile', setId, tile });
      return { ok: true, value: undefined };
    },
    flush: () => saver.flush(),
    dispose: () => saver.dispose(),
  };
}

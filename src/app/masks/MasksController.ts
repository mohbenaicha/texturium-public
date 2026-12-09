import {
  chooseMaterial,
  createBakeQueue,
  findChangedMaps,
  hasMix,
  resetAllRows,
  rowsToBake,
  setRowMix,
  setRowValue,
  type BakeQueue,
  type BakedMaps,
  type BaseMaterialTable,
  type ChangedBake,
  type MapName,
  type MaskRow,
  type MasksRecord,
  type PixelImage,
  type RowMix,
} from '../../materialMasks';
import type { ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { bakeSetIntoMasks } from './bakeSetIntoMasks';
import { createChangedMapBaker } from './changedMapBaker';
import { createIdleSaver, type IdleSaver } from './idleSaver';
import { MASKS_NOT_SAVED, MASKS_UNREADABLE, labelsImage, type BakeMasksInput, type ChangedRects, type MasksControllerPorts } from './masksControllerParts';
import type { OwnedMaps } from './ownedPictureWriter';
import { createOwedWrites, saveOwedMasks } from './saveOwedMasks';

export { MASKS_NOT_SAVED, MASKS_UNREADABLE };
export type { BakeMasksInput, ChangedRects, MasksControllerPorts };

/** What one edit sets on every selected component (the mask core's row edit shape). */
export interface RowPatch {
  material?: string;
  rough?: number;
  metal?: number;
  mix?: Partial<RowMix>;
}

export interface MasksControllerState {
  record: ProjectMasksRecord;
  labels: Uint8Array; // size x size, one byte per texel
  baking: boolean;
  stale: boolean; // the albedo in force is not the one the masks were made from (R19)
  albedoAvailable: boolean; // the source albedo still exists, so the colour mixin can read it (R14)
  message: string | null;
}

export type ReplaceResult = { ok: true; value: undefined; notice?: string } | { ok: false; error: string };

export interface MasksController {
  state(): MasksControllerState | null;
  message(): string | null; // why there are no masks (unreadable), when that is so
  subscribe(callback: () => void): () => void;
  /** The in-memory maps the viewport shows; called after every finished bake, with the maps that bake changed (both after a Bake); an unchanged map is the same object as before. */
  onMaps(callback: (maps: OwnedMaps, changed: readonly MapName[], rects: ChangedRects) => void): () => void;
  load(record: ProjectMasksRecord | undefined): Promise<void>;
  /** Mask-mode R11: merges the set's labels into the record (or replaces it, plan.replaceCurrent), bakes on the start maps, writes the pictures, the labels and the record. */
  bake(input: BakeMasksInput): Promise<ReplaceResult>;
  /** The edits answer once their bake has finished: true when it did, false when it was refused, failed or overtaken (a slider holds its new value until then). */
  editRows(labels: readonly number[], patch: RowPatch): Promise<boolean>;
  setFeather(pixels: number): Promise<boolean>;
  resetAll(): Promise<boolean>;
  setAlbedo(albedo: { inForce: string | null; sourceAvailable: boolean }): void;
  flush(): Promise<boolean>;
  dispose(): void;
}

function applyPatch(row: MaskRow, patch: RowPatch, table: BaseMaterialTable): MaskRow {
  let next = row;
  if (patch.material !== undefined) next = chooseMaterial(next, patch.material, table);
  if (patch.rough !== undefined) next = setRowValue(next, 'rough', patch.rough);
  if (patch.metal !== undefined) next = setRowValue(next, 'metal', patch.metal);
  if (patch.mix !== undefined) next = setRowMix(next, patch.mix);
  return next;
}

/**
 * Mask-mode R13, R14, R17-R19: owns the project's masks record, the in-memory labels and baked maps, the bake queue (one bake at a time, edits merged), the stale check and the
 * subscription. An edit bakes in memory and shows at once; the pictures and the record are saved by the idle saver and at flush points, never by an edit.
 */
export function createMasksController(ports: MasksControllerPorts): MasksController {
  let record: ProjectMasksRecord | null = null;
  let labels: Uint8Array | null = null;
  let maps: OwnedMaps | null = null;
  let table: BaseMaterialTable | null = null;
  let queue: BakeQueue<MasksRecord> | null = null;
  let albedo: { inForce: string | null; sourceAvailable: boolean } = { inForce: null, sourceAvailable: true };
  let message: string | null = null;
  let baking = false;
  let generation = 0; // a load, a replace or a close ends the work of the one before
  let disposed = false;
  let snapshot: MasksControllerState | null = null;
  let greyCache: { key: string; image: PixelImage } | null = null;
  const listeners = new Set<() => void>();
  const mapListeners = new Set<(next: OwnedMaps, changed: readonly MapName[], rects: ChangedRects) => void>();

  const publish = (): void => {
    snapshot = record === null || labels === null ? null : { record, labels, baking, stale: albedo.inForce !== record.albedoPictureId, albedoAvailable: albedo.sourceAvailable, message };
    for (const listener of [...listeners]) listener();
  };

  const owed = createOwedWrites(); // Mask-bake-session R11: what the next save owes

  /** Saves what is owed; true when nothing is left unsaved. A load, a replace or a close during the writes leaves the old record unwritten and the new one untouched. */
  const saveOwed = async (atFlush: boolean): Promise<boolean> => {
    const current = record;
    const baked = maps;
    if (disposed || current === null || baked === null) return true;
    const mine = generation;
    const taken = owed.take();
    const saved = await saveOwedMasks(ports, { record: current, maps: baked }, taken, atFlush, () => (disposed || mine !== generation ? null : record));
    if (saved === 'failed') {
      if (mine === generation) taken.putBack();
      return fail(mine);
    }
    if (saved !== 'nothing' && mine === generation && !disposed) {
      record = { ...(record as ProjectMasksRecord), roughPictureId: saved.rough, metalPictureId: saved.metal };
      message = null;
      publish();
    }
    return true;
  };

  const saver: IdleSaver = createIdleSaver((atFlush) => saveOwed(atFlush), ports.idleMs);

  function fail(mine: number): false {
    if (mine === generation && !disposed) {
      message = MASKS_NOT_SAVED;
      publish();
    }
    return false;
  }

  const readGrey = async (current: ProjectMasksRecord): Promise<PixelImage | undefined> => {
    const key = `${current.albedoPictureId}:${current.size}`;
    if (greyCache?.key === key) return greyCache.image;
    const image = await ports.loadGrey(current.albedoPictureId, current.size);
    if (image === null) return undefined;
    greyCache = { key, image };
    return image;
  };

  let bakedWith: { grey: PixelImage | undefined; coverage: Uint8Array | undefined } | null = null; // what the maps were last baked with; null when not known (after a load)
  const baker = createChangedMapBaker(ports); // Mask-bake-session R5: holds the open bake session

  /** A change no bake reads (a material name, say): the record takes it and is saved; the maps, the viewport and the pictures are not touched. Equal records change nothing at all. */
  const keepWithoutBake = (current: ProjectMasksRecord, next: MasksRecord): boolean => {
    if (JSON.stringify(current.core) === JSON.stringify(next)) return true;
    record = { ...current, core: next };
    owed.markEdit([]);
    publish();
    saver.schedule();
    return true;
  };

  const makeQueue = (): BakeQueue<MasksRecord> =>
    createBakeQueue<MasksRecord>({
      read: () => (record as ProjectMasksRecord).core,
      run: async (next) => {
        const mine = generation;
        const current = record;
        const pixels = labels;
        if (disposed || current === null || pixels === null) return false;
        const rowsChanged = findChangedMaps({ rows: rowsToBake(current.core.rows), feather: current.core.feather }, { rows: rowsToBake(next.rows), feather: next.feather });
        if (rowsChanged === null && bakedWith === null) return keepWithoutBake(current, next); // R4: nothing the bake reads differs
        try {
          const grey = hasMix(next.rows) && albedo.sourceAvailable ? await readGrey(current) : undefined;
          const coverage = ports.islandCoverage?.(current.size) ?? undefined; // R28: the gutter is recomputed from this bake
          // R4: the grey and the coverage are read by the bake of both maps; one that is not what the maps were baked with changes both maps at every label
          const inputsMoved = bakedWith !== null && (bakedWith.grey !== grey || bakedWith.coverage !== coverage);
          const changed: ChangedBake | null = inputsMoved ? { maps: ['rough', 'metal'], labels: 'all' } : rowsChanged;
          if (changed === null) return keepWithoutBake(current, next);
          baking = true;
          publish();
          const start = maps !== null ? { rough: maps.rough, metal: maps.metal } : await ports.loadOwnedMaps?.({ rough: current.roughPictureId, metal: current.metalPictureId }, current.size); // texels with no mask keep what the pictures hold now (R14)
          if (disposed || mine !== generation) return false; // a load, a Bake or a close during the reads: no session for a record that has ended (R5)
          const input = { labels: labelsImage(pixels, current.size), record: next, ...(grey === undefined ? {} : { grey }), edges: 'clamp' as const, ...(coverage === undefined ? {} : { coverage }) };
          const changedNames: readonly MapName[] = start === null || start === undefined ? ['rough', 'metal'] : changed.maps;
          let rects: ChangedRects = {};
          let baked: BakedMaps;
          if (start === null || start === undefined) baked = await ports.bake(input);
          else ({ baked, rects } = await baker.bake(input, start, changed, () => disposed || mine !== generation));
          if (disposed || mine !== generation) return false;
          record = { ...(record as ProjectMasksRecord), core: next };
          maps = baked;
          bakedWith = { grey, coverage };
          owed.markEdit(changedNames);
          baking = false;
          message = null;
          publish();
          for (const listener of [...mapListeners]) listener(baked, changedNames, rects);
          saver.schedule();
          return true;
        } catch {
          if (!disposed && mine === generation) {
            baking = false;
            message = MASKS_NOT_SAVED;
            publish();
          }
          return false;
        }
      },
    });

  const ensureTable = async (): Promise<BaseMaterialTable | null> => {
    if (table !== null) return table;
    try {
      table = await ports.loadTable();
    } catch {
      table = null;
    }
    return table;
  };

  /** Sends a change to the bake queue; the answer is whether the bake that carried it finished (false: refused, failed or overtaken by a load or close). */
  const change = (update: (core: MasksRecord, loaded: BaseMaterialTable) => MasksRecord): Promise<boolean> => {
    if (disposed || record === null) return Promise.resolve(false);
    const submit = (loaded: BaseMaterialTable): Promise<boolean> => queue?.submit((core) => update(core, loaded)) ?? Promise.resolve(false);
    if (table !== null) return submit(table);
    return ensureTable().then((loaded) => (loaded === null ? false : submit(loaded)));
  };

  const adopt = (next: ProjectMasksRecord, pixels: Uint8Array, baked: OwnedMaps | null): void => {
    generation += 1;
    owed.clear(); // a Bake or a load starts with both pictures as written (R11)
    baker.end(); // the maps and the labels are new (R5)
    bakedWith = null;
    record = next;
    labels = pixels;
    maps = baked;
    baking = false;
    message = null;
    queue = makeQueue();
    publish();
  };

  return {
    state: () => snapshot,
    message: () => (record === null ? message : null),
    subscribe(callback) {
      listeners.add(callback);
      return () => void listeners.delete(callback);
    },
    onMaps(callback) {
      mapListeners.add(callback);
      return () => void mapListeners.delete(callback);
    },

    async load(stored) {
      generation += 1;
      owed.clear(); // what the old record owed is not the new one's (R11)
      baker.end(); // R5: closing or replacing the record ends its session
      record = null;
      labels = null;
      maps = null;
      message = null;
      queue = null;
      if (stored === undefined) return publish();
      const mine = generation;
      const blob = await ports.store.readBlob(ports.projectId, stored.labelsBlobKey);
      const pixels = blob === null ? null : await ports.decodeLabels(blob);
      if (disposed || mine !== generation) return undefined;
      if (pixels === null) {
        message = MASKS_UNREADABLE;
        return publish();
      }
      adopt(stored, pixels, null);
      return undefined;
    },

    async bake(input) {
      await saver.flush(); // the masks being merged into keep what they last showed
      if (disposed) return { ok: false, error: MASKS_NOT_SAVED };
      const loaded = await ensureTable();
      if (loaded === null) return { ok: false, error: 'The material list could not be loaded.' };
      const outcome = await bakeSetIntoMasks(ports, record === null || labels === null ? null : { record, labels }, input, loaded);
      if (!outcome.ok) return outcome;
      if (disposed) return { ok: true, value: undefined };
      const { record: next, grey } = outcome;
      adopt(next, outcome.labels, outcome.maps);
      bakedWith = { grey, coverage: ports.islandCoverage?.(next.size) ?? undefined };
      if (grey !== undefined) greyCache = { key: `${next.albedoPictureId}:${next.size}`, image: grey }; // the next edit reads this same grey
      for (const listener of [...mapListeners]) listener(outcome.maps, ['rough', 'metal'], {});
      return outcome.notice === undefined ? { ok: true, value: undefined } : { ok: true, value: undefined, notice: outcome.notice };
    },
    editRows(wanted, patch) {
      if (patch.mix?.on === true && !albedo.sourceAvailable) return Promise.resolve(false); // the colour mixin needs the source albedo
      const set = new Set(wanted);
      return change((core, loaded) => ({ ...core, rows: core.rows.map((row) => (set.has(row.label) ? applyPatch(row, patch, loaded) : row)) }));
    },
    setFeather: (pixels) => change((core) => ({ ...core, feather: pixels })),
    resetAll: () => change((core, loaded) => ({ ...core, rows: resetAllRows(core.rows, loaded) })),

    setAlbedo(next) {
      albedo = next;
      publish();
    },

    flush: () => saver.flushAll(), // R11: both pictures are current on disk after a flush, a deleted one is recreated; in the saver's loop, so no idle save overlaps it

    dispose() {
      disposed = true;
      generation += 1;
      saver.dispose();
      baker.end();
      listeners.clear();
      mapListeners.clear();
      ports.dispose?.();
    },
  };
}

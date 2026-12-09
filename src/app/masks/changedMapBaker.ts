import { rowsToBake, type BakedMaps, type ChangedBake, type MapName, type PixelImage } from '../../materialMasks';
import { applyMapResult, type MapRect, type MapResult } from '../../materialMasks/bake/mapResult';
import type { BakeSessionHandle } from './MaskBakeSessionClient';
import type { ChangedRects, MasksControllerPorts } from './masksControllerParts';

type BakeJobInput = Parameters<MasksControllerPorts['bake']>[0];

export interface ChangedMapBaker {
  /**
   * Mask-bake-session R4: bakes the named maps over `start`; the maps not named stay the very objects they were. `isStale` says the record the bake was asked for has ended:
   * a session that fails then rejects the bake instead of running the one-shot job.
   */
  bake(input: BakeJobInput, start: BakedMaps, changed: ChangedBake, isStale: () => boolean): Promise<{ baked: BakedMaps; rects: ChangedRects }>;
  /** Ends the open session, if any: the next bake starts a new one. */
  end(): void;
}

/** Mask-bake-session R5, R6, R12: owns the bake session of one record, its one-shot fallback and the patching of changed rectangles. */
export function createChangedMapBaker(ports: Pick<MasksControllerPorts, 'bake' | 'bakeMaps' | 'startBakeSession'>): ChangedMapBaker {
  // Mask-bake-session R5: the open session, if any, with what it was started from (the page keeps the same objects to tell when a start is stale).
  let session: { handle: BakeSessionHandle; coverage: Uint8Array | undefined; grey: PixelImage | undefined } | null = null;

  const end = (): void => {
    session?.handle.end();
    session = null;
  };

  /** The session when there is one (R5, R6), else, or when it fails, the one-shot job (R12): both give the same bytes. */
  const bakeNamed = async (input: BakeJobInput, start: BakedMaps, changed: ChangedBake, isStale: () => boolean): Promise<Partial<Record<MapName, PixelImage | MapResult>>> => {
    if (session !== null && (session.coverage !== input.coverage || !session.handle.alive())) end(); // another model or a dead worker: start anew
    if (session === null && ports.startBakeSession !== undefined) {
      try {
        session = { handle: ports.startBakeSession({ size: input.labels.width, labels: input.labels.data, maps: start, ...(input.coverage === undefined ? {} : { coverage: input.coverage }), ...(input.grey === undefined ? {} : { grey: input.grey }) }), coverage: input.coverage, grey: input.grey };
      } catch {
        session = null; // no worker here: the one-shot job does it
      }
    }
    if (session !== null) {
      try {
        if (session.grey !== input.grey) {
          session.handle.setGrey(input.grey ?? null);
          session.grey = input.grey;
        }
        return await session.handle.edit({ rows: rowsToBake(input.record.rows), feather: input.record.feather, maps: changed.maps, changedLabels: changed.labels });
      } catch {
        end();
        if (isStale()) throw new Error('The masks were closed.');
      }
    }
    const base = { ...input, base: start };
    return ports.bakeMaps === undefined ? ports.bake(base) : ports.bakeMaps({ ...base, maps: changed.maps });
  };

  return {
    async bake(input, start, changed, isStale) {
      const named = changed.maps;
      const part = await bakeNamed(input, start, changed, isStale);
      const rects: Partial<Record<MapName, readonly MapRect[]>> = {};
      const next = (which: MapName): PixelImage => {
        const was = start[which];
        const got = part[which];
        if (!named.includes(which) || got === undefined) return was;
        if (!('kind' in got)) return got; // the one-shot job answers whole pictures
        if (got.kind === 'rects') rects[which] = got.rects; // R6: the previous map is copied, the rectangles laid over it
        return { ...was, data: applyMapResult(was.data, was.width, got) };
      };
      return { baked: { rough: next('rough'), metal: next('metal') }, rects };
    },
    end,
  };
}

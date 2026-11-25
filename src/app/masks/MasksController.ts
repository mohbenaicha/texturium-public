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
  type Component,
  type MapName,
  type MaskRow,
  type MasksRecord,
  type MaterialMatch,
  type PixelImage,
  type RowMix,
} from '../../materialMasks';
import { applyMapResult, type MapRect, type MapResult } from '../../materialMasks/bake/mapResult';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import type { MaskPlan } from '../../projects/records/maskPlanRecord';
import { masksBlobKey, type ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { resolvePlanMatches } from './buildRowsFromPlan';
import { buildMergedCore } from './buildMergedCore';
import { createIdleSaver, type IdleSaver } from './idleSaver';
import type { BakeSessionHandle, SessionStartInput } from './MaskBakeSessionClient';
import { mergeLabels } from './mergeLabels';
import { resampleBytes } from './resampleBytes';
import { writeOwnedPictures, type OwnedMaps, type OwnedWriterDeps } from './ownedPictureWriter';

export const MASKS_NOT_SAVED = 'The masks could not be saved.';
export const MASKS_UNREADABLE = 'The material masks could not be read.';
const BAKE_FAILED = 'Could not bake the masks. Nothing changed.';
const NOT_APPLIED = 'The masks were saved but could not be applied. Apply them from the Materials tab.';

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

export interface BakeMasksInput {
  setLabels: Uint8Array; // size x size: the set's label where the bake touched a texel, NONE_LABEL elsewhere
  hiddenTexels: Uint8Array | null; // size x size, 1 under a hidden triangle
  startMaps: BakedMaps; // the rough and metal images as they are now, at size
  size: number;
  plan: MaskPlan;
  setId: string;
}

export type ReplaceResult = { ok: true; value: undefined; notice?: string } | { ok: false; error: string };

export interface MasksControllerPorts {
  store: Pick<ProjectStore, 'saveMasks' | 'readBlob'> & OwnedWriterDeps['store'];
  projectId: string;
  materials(): readonly PictureTarget[]; // the shown model's materials
  newId(): string;
  now(): number;
  loadTable(): Promise<BaseMaterialTable>;
  matchNow(components: readonly Component[]): Promise<MaterialMatch[] | null>;
  bake(input: { labels: PixelImage; record: MasksRecord; grey?: PixelImage; edges: 'clamp'; base?: BakedMaps; keep?: Uint8Array; coverage?: Uint8Array }): Promise<BakedMaps>;
  /** Mask-bake-session R4: the bake of the named maps only (an edit's changed maps), each equal to that map of `bake`. Absent: an edit uses `bake` and takes the named maps from it. */
  bakeMaps?(input: { labels: PixelImage; record: MasksRecord; maps: MapName[]; grey?: PixelImage; edges: 'clamp'; base: BakedMaps; coverage?: Uint8Array }): Promise<Partial<BakedMaps>>;
  /** Mask-bake-session R5: opens a bake session on copies of the labels, the maps, the coverage and the grey. Absent, or throwing (no worker): an edit uses the one-shot job. */
  startBakeSession?(input: SessionStartInput): BakeSessionHandle;
  /** Mask-mode R28: the model's island coverage at `size` x `size` (one byte per texel, 1 = under an island triangle); null when the model has no UV layout. Absent: no gutter dilation. */
  islandCoverage?(size: number): Uint8Array | null;
  encodeGrey(image: PixelImage): Promise<Blob>;
  decodeLabels(blob: Blob): Promise<Uint8Array | null>;
  loadGrey(albedoPictureId: string | null, size: number): Promise<PixelImage | null>; // the source albedo's grey at the labels' size
  loadOwnedMaps?(ids: { rough: string | null; metal: string | null }, size: number): Promise<BakedMaps | null>; // the two owned pictures as stored, for an edit that follows a reload (mask-mode R14); absent or null: no start
  idleMs?: number;
  /** Mask-bake-session R3: called once when the controller is disposed, so the ports drop what they cache (the island coverage). */
  dispose?(): void;
}

/** Mask-bake-session R6: for a changed map, the only rectangles that differ from the map before; a changed map with no entry changed anywhere (or is not known to be sparse). */
export type ChangedRects = Partial<Record<MapName, readonly MapRect[]>>;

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

const labelsImage = (labels: Uint8Array, size: number): PixelImage => ({ width: size, height: size, channels: 1, data: labels });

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

  const ownedDeps = (): OwnedWriterDeps => ({ store: ports.store, projectId: ports.projectId, materials: ports.materials(), encode: ports.encodeGrey });

  // Mask-bake-session R11: what the next save owes. A save takes a snapshot and clears these before it writes (an edit made during the write flags them again); a failed save puts the snapshot back.
  const changedMaps = new Set<MapName>();
  let recordChanged = false;

  const clearOwed = (): void => {
    changedMaps.clear();
    recordChanged = false;
  };

  /** Writes the flagged pictures (and, at a flush point, any picture gone from the project) and then the record; true when nothing is left unsaved. */
  const saveOwed = async (atFlush: boolean): Promise<boolean> => {
    const current = record;
    const baked = maps;
    if (disposed || current === null || baked === null) return true;
    const mine = generation;
    const owed = { maps: [...changedMaps], record: recordChanged };
    clearOwed();
    const putBack = (): void => {
      for (const which of owed.maps) changedMaps.add(which);
      recordChanged = recordChanged || owed.record;
    };
    const written = await writeOwnedPictures(ownedDeps(), { setId: current.setId, ids: { rough: current.roughPictureId, metal: current.metalPictureId }, maps: baked, applyTo: 'empty', only: owed.maps, recreateMissing: atFlush });
    if (!written.ok) {
      if (mine === generation) putBack();
      return fail(mine);
    }
    const latest = record;
    if (disposed || mine !== generation || latest === null) return true;
    const idsMoved = written.value.rough !== current.roughPictureId || written.value.metal !== current.metalPictureId;
    if (owed.maps.length === 0 && !owed.record && !idsMoved) return true; // R11: a flush that found both pictures current writes nothing
    const next: ProjectMasksRecord = { ...latest, roughPictureId: written.value.rough, metalPictureId: written.value.metal };
    const saved = await ports.store.saveMasks(ports.projectId, next);
    if (!saved.ok) {
      if (mine === generation) putBack();
      return fail(mine);
    }
    if (mine === generation && !disposed) {
      record = { ...(record ?? next), roughPictureId: next.roughPictureId, metalPictureId: next.metalPictureId };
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

  // Mask-bake-session R5: the open session, if any, with what it was started from (the page keeps the same objects to tell when a start is stale).
  let bakedWith: { grey: PixelImage | undefined; coverage: Uint8Array | undefined } | null = null; // what the maps were last baked with; null when not known (after a load)
  let session: { handle: BakeSessionHandle; coverage: Uint8Array | undefined; grey: PixelImage | undefined } | null = null;

  const endSession = (): void => {
    session?.handle.end();
    session = null;
  };

  /** Mask-bake-session R4: bakes the named maps over `start`; the maps not named stay the very objects they were. */
  const bakeChanged = async (input: Parameters<MasksControllerPorts['bake']>[0], start: BakedMaps, changed: ChangedBake): Promise<{ baked: BakedMaps; rects: ChangedRects }> => {
    const named = changed.maps;
    const part = await bakeNamed(input, start, changed);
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
  };

  /** The session when there is one (R5, R6), else, or when it fails, the one-shot job (R12): both give the same bytes. */
  const bakeNamed = async (input: Parameters<MasksControllerPorts['bake']>[0], start: BakedMaps, changed: ChangedBake): Promise<Partial<Record<MapName, PixelImage | MapResult>>> => {
    const mine = generation;
    if (session !== null && (session.coverage !== input.coverage || !session.handle.alive())) endSession(); // another model or a dead worker: start anew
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
        endSession();
        if (disposed || mine !== generation) throw new Error('The masks were closed.');
      }
    }
    const base = { ...input, base: start };
    return ports.bakeMaps === undefined ? ports.bake(base) : ports.bakeMaps({ ...base, maps: changed.maps });
  };

  /** A change no bake reads (a material name, say): the record takes it and is saved; the maps, the viewport and the pictures are not touched. Equal records change nothing at all. */
  const keepWithoutBake = (current: ProjectMasksRecord, next: MasksRecord): boolean => {
    if (JSON.stringify(current.core) === JSON.stringify(next)) return true;
    record = { ...current, core: next };
    recordChanged = true;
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
          else ({ baked, rects } = await bakeChanged(input, start, changed));
          if (disposed || mine !== generation) return false;
          record = { ...(record as ProjectMasksRecord), core: next };
          maps = baked;
          bakedWith = { grey, coverage };
          for (const which of changedNames) changedMaps.add(which);
          recordChanged = true;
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
    clearOwed(); // a Bake or a load starts with both pictures as written (R11)
    endSession(); // the maps and the labels are new (R5)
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
      clearOwed(); // what the old record owed is not the new one's (R11)
      endSession(); // R5: closing or replacing the record ends its session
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

    async bake({ setLabels, hiddenTexels, startMaps, size, plan, setId }) {
      await saver.flush(); // the masks being merged into keep what they last showed
      if (disposed) return { ok: false, error: MASKS_NOT_SAVED };
      const loaded = await ensureTable();
      if (loaded === null) return { ok: false, error: 'The material list could not be loaded.' };
      const current = record;
      const replaceCurrent = plan.replaceCurrent === true;
      const merging = current !== null && labels !== null && !replaceCurrent;
      const target = merging ? Math.max(size, current.size) : size; // R11 step 1: a merge never loses the record's resolution
      const bytesAt = (data: Uint8Array): Uint8Array => resampleBytes(data, size, target);
      const merged = mergeLabels({
        record: current === null ? null : { size: current.size, componentIds: current.componentIds },
        recordLabels: labels,
        setLabels: bytesAt(setLabels),
        plan,
        hiddenTexels: hiddenTexels === null ? null : bytesAt(hiddenTexels),
        replaceCurrent,
        size: target,
      });
      if (!merged.ok) return { ok: false, error: merged.error };
      const matches = await resolvePlanMatches(plan, ports.matchNow);
      const core = buildMergedCore(merging ? current.core : null, merged.value, plan, matches, loaded);
      const base: BakedMaps = { rough: { ...startMaps.rough, width: target, height: target, data: bytesAt(startMaps.rough.data) }, metal: { ...startMaps.metal, width: target, height: target, data: bytesAt(startMaps.metal.data) } };
      const grey = hasMix(core.rows) ? ((await ports.loadGrey(plan.albedoPictureId, target)) ?? undefined) : undefined;
      let baked: BakedMaps;
      try {
        const mergedLabels = labelsImage(merged.value.labels, target);
        const keepTexels = hiddenTexels === null ? undefined : bytesAt(hiddenTexels);
        const coverage = ports.islandCoverage?.(target) ?? undefined; // R28: the gutter is recomputed from this bake
        baked = await ports.bake({ labels: mergedLabels, record: core, edges: 'clamp', base, ...(keepTexels === undefined ? {} : { keep: keepTexels }), ...(grey === undefined ? {} : { grey }), ...(coverage === undefined ? {} : { coverage }) });
      } catch {
        return { ok: false, error: BAKE_FAILED };
      }
      const ids = merging ? { rough: current.roughPictureId, metal: current.metalPictureId } : { rough: null, metal: null };
      const written = await writeOwnedPictures(ownedDeps(), { setId, ids, maps: baked, applyTo: merging ? 'empty' : 'all' });
      if (!written.ok) return { ok: false, error: MASKS_NOT_SAVED };
      const next: ProjectMasksRecord = {
        setId, albedoPictureId: plan.albedoPictureId, size: target, labelsBlobKey: masksBlobKey(ports.newId()), roughPictureId: written.value.rough, metalPictureId: written.value.metal,
        componentIds: merged.value.componentIds, core, createdAt: ports.now(),
      };
      const saved = await ports.store.saveMasks(ports.projectId, next, await ports.encodeGrey(labelsImage(merged.value.labels, target)));
      if (!saved.ok) return { ok: false, error: MASKS_NOT_SAVED };
      if (disposed) return { ok: true, value: undefined };
      adopt(next, merged.value.labels, baked);
      bakedWith = { grey, coverage: ports.islandCoverage?.(target) ?? undefined };
      if (grey !== undefined) greyCache = { key: `${next.albedoPictureId}:${next.size}`, image: grey }; // the next edit reads this same grey
      for (const listener of [...mapListeners]) listener(baked, ['rough', 'metal'], {});
      return 'notApplied' in written ? { ok: true, value: undefined, notice: NOT_APPLIED } : { ok: true, value: undefined };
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
      endSession();
      listeners.clear();
      mapListeners.clear();
      ports.dispose?.();
    },
  };
}

import {
  DEFAULT_FEATHER,
  chooseMaterial,
  createBakeQueue,
  hasMix,
  resetAllRows,
  setRowMix,
  setRowValue,
  type BakeQueue,
  type BakedMaps,
  type BaseMaterialTable,
  type Component,
  type MaskRow,
  type MasksRecord,
  type MaterialMatch,
  type PixelImage,
  type RowMix,
} from '../../materialMasks';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import type { MaskPlan } from '../../projects/records/maskPlanRecord';
import { masksBlobKey, type ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { buildRowsFromPlan, resolvePlanMatches } from './buildRowsFromPlan';
import { createIdleSaver, type IdleSaver } from './idleSaver';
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

export type ReplaceResult = { ok: true; value: undefined; notice?: string } | { ok: false; error: string };

export interface MasksControllerPorts {
  store: Pick<ProjectStore, 'saveMasks' | 'readBlob'> & OwnedWriterDeps['store'];
  projectId: string;
  materials(): readonly PictureTarget[]; // the shown model's materials
  newId(): string;
  now(): number;
  loadTable(): Promise<BaseMaterialTable>;
  matchNow(components: readonly Component[]): Promise<MaterialMatch[] | null>;
  bake(input: { labels: PixelImage; record: MasksRecord; grey?: PixelImage; edges: 'clamp' }): Promise<BakedMaps>;
  encodeGrey(image: PixelImage): Promise<Blob>;
  decodeLabels(blob: Blob): Promise<Uint8Array | null>;
  loadGrey(albedoPictureId: string, size: number): Promise<PixelImage | null>; // the source albedo's grey at the labels' size
  idleMs?: number;
}

export interface MasksController {
  state(): MasksControllerState | null;
  message(): string | null; // why there are no masks (unreadable), when that is so
  subscribe(callback: () => void): () => void;
  /** The in-memory maps the viewport shows; called after every finished bake. */
  onMaps(callback: (maps: OwnedMaps) => void): () => void;
  load(record: ProjectMasksRecord | undefined): Promise<void>;
  replace(input: { labels: Uint8Array; size: number; plan: MaskPlan; setId: string }): Promise<ReplaceResult>;
  editRows(labels: readonly number[], patch: RowPatch): void;
  setFeather(pixels: number): void;
  resetAll(): void;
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
  const mapListeners = new Set<(next: OwnedMaps) => void>();

  const publish = (): void => {
    snapshot = record === null || labels === null ? null : { record, labels, baking, stale: albedo.inForce !== record.albedoPictureId, albedoAvailable: albedo.sourceAvailable, message };
    for (const listener of [...listeners]) listener();
  };

  const ownedDeps = (): OwnedWriterDeps => ({ store: ports.store, projectId: ports.projectId, materials: ports.materials(), encode: ports.encodeGrey });

  const saver: IdleSaver = createIdleSaver(async () => {
    const current = record;
    const baked = maps;
    if (disposed || current === null || baked === null) return true;
    const mine = generation;
    const written = await writeOwnedPictures(ownedDeps(), { setId: current.setId, ids: { rough: current.roughPictureId, metal: current.metalPictureId }, maps: baked, applyTo: 'empty' });
    if (!written.ok) return fail(mine);
    const latest = record;
    if (disposed || mine !== generation || latest === null) return true;
    const next: ProjectMasksRecord = { ...latest, roughPictureId: written.value.rough, metalPictureId: written.value.metal };
    const saved = await ports.store.saveMasks(ports.projectId, next);
    if (!saved.ok) return fail(mine);
    if (mine === generation && !disposed) {
      record = { ...(record ?? next), roughPictureId: next.roughPictureId, metalPictureId: next.metalPictureId };
      message = null;
      publish();
    }
    return true;
  }, ports.idleMs);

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

  const makeQueue = (): BakeQueue<MasksRecord> =>
    createBakeQueue<MasksRecord>({
      read: () => (record as ProjectMasksRecord).core,
      run: async (next) => {
        const mine = generation;
        const current = record;
        const pixels = labels;
        if (disposed || current === null || pixels === null) return false;
        baking = true;
        publish();
        try {
          const grey = hasMix(next.rows) && albedo.sourceAvailable ? await readGrey(current) : undefined;
          const baked = await ports.bake({ labels: labelsImage(pixels, current.size), record: next, ...(grey === undefined ? {} : { grey }), edges: 'clamp' });
          if (disposed || mine !== generation) return false;
          record = { ...(record as ProjectMasksRecord), core: next };
          maps = baked;
          baking = false;
          message = null;
          publish();
          for (const listener of [...mapListeners]) listener(baked);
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

  const change = (update: (core: MasksRecord, loaded: BaseMaterialTable) => MasksRecord): void => {
    if (disposed || record === null) return;
    const submit = (loaded: BaseMaterialTable): void => void queue?.submit((core) => update(core, loaded));
    if (table !== null) submit(table);
    else void ensureTable().then((loaded) => loaded !== null && submit(loaded));
  };

  const adopt = (next: ProjectMasksRecord, pixels: Uint8Array, baked: OwnedMaps | null): void => {
    generation += 1;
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

    async replace({ labels: pixels, size, plan, setId }) {
      await saver.flush(); // the masks being replaced keep what they last showed
      if (disposed) return { ok: false, error: MASKS_NOT_SAVED };
      const loaded = await ensureTable();
      if (loaded === null) return { ok: false, error: 'The material list could not be loaded.' };
      const matches = await resolvePlanMatches(plan, ports.matchNow);
      const core: MasksRecord = { source: 'model', palette: plan.palette, feather: DEFAULT_FEATHER, rows: buildRowsFromPlan(plan, matches, loaded) };
      let baked: BakedMaps;
      try {
        baked = await ports.bake({ labels: labelsImage(pixels, size), record: core, edges: 'clamp' });
      } catch {
        return { ok: false, error: BAKE_FAILED };
      }
      const written = await writeOwnedPictures(ownedDeps(), { setId, ids: { rough: null, metal: null }, maps: baked, applyTo: 'all' });
      if (!written.ok) return { ok: false, error: MASKS_NOT_SAVED };
      const next: ProjectMasksRecord = { setId, albedoPictureId: plan.albedoPictureId, size, labelsBlobKey: masksBlobKey(ports.newId()), roughPictureId: written.value.rough, metalPictureId: written.value.metal, core, createdAt: ports.now() };
      const saved = await ports.store.saveMasks(ports.projectId, next, await ports.encodeGrey(labelsImage(pixels, size)));
      if (!saved.ok) return { ok: false, error: MASKS_NOT_SAVED };
      if (disposed) return { ok: true, value: undefined };
      adopt(next, pixels, baked);
      for (const listener of [...mapListeners]) listener(baked);
      return 'notApplied' in written ? { ok: true, value: undefined, notice: NOT_APPLIED } : { ok: true, value: undefined };
    },

    editRows(wanted, patch) {
      if (patch.mix?.on === true && !albedo.sourceAvailable) return; // the colour mixin needs the source albedo
      const set = new Set(wanted);
      change((core, loaded) => ({ ...core, rows: core.rows.map((row) => (set.has(row.label) ? applyPatch(row, patch, loaded) : row)) }));
    },
    setFeather: (pixels) => change((core) => ({ ...core, feather: pixels })),
    resetAll: () => change((core, loaded) => ({ ...core, rows: resetAllRows(core.rows, loaded) })),

    setAlbedo(next) {
      albedo = next;
      publish();
    },

    flush: () => saver.flush(),

    dispose() {
      disposed = true;
      generation += 1;
      saver.dispose();
      listeners.clear();
      mapListeners.clear();
    },
  };
}

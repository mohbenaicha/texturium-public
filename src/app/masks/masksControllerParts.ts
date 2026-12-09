/** What the masks controller and the three parts of it share. `MasksController.ts` re-exports what is public. */
import type { BakedMaps, BaseMaterialTable, Component, MapName, MasksRecord, MaterialMatch, PixelImage } from '../../materialMasks';
import type { MapRect } from '../../materialMasks/bake/mapResult';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import type { MaskPlan } from '../../projects/records/maskPlanRecord';
import type { BakeSessionHandle, SessionStartInput } from './MaskBakeSessionClient';
import type { OwnedWriterDeps } from './ownedPictureWriter';

export const MASKS_NOT_SAVED = 'The masks could not be saved.';
export const MASKS_UNREADABLE = 'The material masks could not be read.';
export const BAKE_FAILED = 'Could not bake the masks. Nothing changed.';
export const NOT_APPLIED = 'The masks were saved but could not be applied. Apply them from the Materials tab.';

export interface BakeMasksInput {
  setLabels: Uint8Array; // size x size: the set's label where the bake touched a texel, NONE_LABEL elsewhere
  hiddenTexels: Uint8Array | null; // size x size, 1 under a hidden triangle
  startMaps: BakedMaps; // the rough and metal images as they are now, at size
  size: number;
  plan: MaskPlan;
  setId: string;
}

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

export const labelsImage = (labels: Uint8Array, size: number): PixelImage => ({ width: size, height: size, channels: 1, data: labels });

/** What the picture writer needs; the materials are those of the model shown at the call. */
export const ownedWriterDeps = (ports: MasksControllerPorts): OwnedWriterDeps => ({ store: ports.store, projectId: ports.projectId, materials: ports.materials(), encode: ports.encodeGrey });

import type { BufferGeometry, IUniform, ShaderMaterial, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { accumulateAuxBase, type AuxBaseResources } from '../reproject/accumulateAuxBase';
import { bakeTexture, type BakeResult } from '../reproject/bakeTexture';
import { AUX_BASE_SIZE_PX, MAX_BAKE_AUX_SIZE_PX } from '../reproject/reprojectParams';
import type { CoreResources } from '../reproject/buildCoreResources';
import type { ImageSource } from '../reproject/imageSource';
import type { BrushMaps } from '../weights/brushMaps';
import type { OverlapTable } from '../weights/overlapTable';
import { releaseDrag, warmReleaseDrag, type LayerRect, type OpenDrag } from '../weights/releaseDrag';
import { stampBrush, type BrushStamp, type LevelStamp } from '../weights/stampBrush';
import type { TileKey } from '../weights/undoStack';
import type { PaletteColours } from '../reproject/paletteSnap';
import type { SetPolicy } from './setPolicy';
import { buildSessionGpu, createOrRefreshLiveMaterial, type SessionGpu } from './buildSessionResources';
import type { BrushTileRecord } from './sessionTypes';

// Everything createSession has built for one projection set; the set takes ownership, the allocation ledger included.
interface ResidentGpuInputs {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  cameras: CameraRecord[];
  atlases: AtlasRecord[];
  images: ImageSource; // opened again by a rebuild; nothing decoded is kept here
  gpu: SessionGpu;
  ledger: AllocationLedger;
  cutCos: IUniform<number>; // R55: the max-angle uniform every material of the set shares; kept across rebuilds
  policy: Pick<SetPolicy, 'blend' | 'fill' | 'levelRule'>; // the set's policy, fixed for its life
  palette?: ReadonlyArray<PaletteColours>; // a mask set's colours, kept for a rebuild after context loss
}

// What is resident on the GPU for one projection set (R35): the core resources, brush maps and aux base, and the live blend
// material, with the inputs a rebuild after context loss needs (R38). It owns the lifetime of all of it, the brush maps included
// (their contents outside a stroke belong to BrushMapStore), and is the only code that touches the raw GPU set. The live material
// stays the same object across a rebuild: the viewport holds it. What is made from the set only to be looked at is LiveDisplay's.
export class ResidentGpuSet {
  private current: SessionGpu;
  private freed = false; // `current` was released and not yet replaced
  private readonly live: ShaderMaterial;
  private readonly inputs: Omit<ResidentGpuInputs, 'gpu'>; // what a rebuild needs; the first GPU set is not kept here, so a rebuild lets it go

  constructor({ gpu, ...inputs }: ResidentGpuInputs) {
    this.inputs = inputs;
    this.current = gpu;
    this.live = createOrRefreshLiveMaterial(this.current, undefined, inputs.policy.blend, inputs.policy.levelRule);
    this.warmRelease();
  }

  // Engine R68: only a level set releases Layer drags into the maps.
  private warmRelease(): void {
    if (this.inputs.policy.levelRule) warmReleaseDrag(this.inputs.renderer, this.current.brush, this.current.core);
  }

  get liveMaterial(): ShaderMaterial {
    return this.live;
  }

  get memoryMiB(): number {
    return this.inputs.ledger.totalMiB;
  }

  // The core resources as they are now; a rebuild replaces them, so callers ask each time and keep nothing.
  get core(): CoreResources {
    return this.current.core;
  }

  // The brush maps as they are now; a rebuild replaces them, so callers ask each time and keep nothing.
  get brushMaps(): BrushMaps {
    return this.current.brush;
  }

  // The 6x6 overlap table measured at entry; it does not depend on the GPU or on layer values.
  get overlap(): OverlapTable {
    return this.current.overlap;
  }

  // R24, R25, R27: one stamp into the brush maps; the tiles it changed.
  stamp(stamp: BrushStamp, active: boolean[], layerValues: number[], captureBefore: (keys: TileKey[]) => void, enabled?: boolean[], level?: LevelStamp): TileKey[] {
    return stampBrush(this.inputs.renderer, this.current.brush, this.current.core, stamp, active, layerValues, captureBefore, enabled, level);
  }

  // R66: a released Layer drag written into the brush maps, inside the rectangles.
  releaseDrag(drag: OpenDrag, layerValues: number[], rects: LayerRect[]): void {
    releaseDrag(this.inputs.renderer, this.current.brush, this.current.core, drag, layerValues, rects);
  }

  // R30: the blend of the six layers (with their brushes and the aux base) written into a texture of sizePx.
  // Asynchronous so the session stays in `baking` across at least one await, as the contract has it.
  // R56: `start` is what a texel keeps when the bake does not write it, at the bake's size; without it the bake starts from opaque black.
  async bake(layerValues: number[], sizePx: number, hooks: ProgressHooks, options: { fill?: boolean; hiddenTexels?: Uint8Array | null } = {}, start?: Uint8ClampedArray): Promise<Result<BakeResult>> {
    const { renderer, geometry, cameras, atlases, images, ledger } = this.inputs;
    // R30: close-ups would be upscaled from the resident base in a larger bake, so one is built for this bake and freed after it.
    const auxCameras = cameras.slice(6);
    let large: AuxBaseResources | undefined;
    if (sizePx > AUX_BASE_SIZE_PX && auxCameras.length > 0) {
      const built = await accumulateAuxBase(renderer, geometry, this.current.core, auxCameras, atlases, images, ledger, { sizePx: Math.min(sizePx, MAX_BAKE_AUX_SIZE_PX), ledgerName: 'aux base (transient)' }, hooks);
      if (!built.ok) return built;
      large = built.value;
    }
    try {
      return await bakeTexture(renderer, geometry, this.current.core, (large ?? this.current.aux).target.texture, layerValues, sizePx, ledger, hooks, this.current.brush, this.inputs.policy, {
        ...(options.fill === undefined ? {} : { fill: options.fill }),
        ...(options.hiddenTexels === undefined ? {} : { hiddenTexels: options.hiddenTexels }),
        ...(start === undefined ? {} : { start }),
      });
    } finally {
      large?.dispose();
    }
  }

  // R38, first half of a rebuild: frees the current GPU set and builds a new one from the original inputs and the given brush
  // tiles. Nothing points at the new set until adopt(); a failed build leaves the old one freed (the session stays in `rebuilding`).
  async buildReplacement(brushTiles: BrushTileRecord[], hooks: ProgressHooks): Promise<Result<SessionGpu>> {
    const { renderer, geometry, cameras, images, atlases, ledger, palette, cutCos } = this.inputs;
    this.discard();
    return buildSessionGpu(renderer, { geometry, cameras, images, atlases, brushTiles, cutCos, ...(palette ? { palette } : {}), overlap: this.current.overlap }, ledger, hooks);
  }

  // R38, second half: the new set replaces the old one and the live material is pointed at it.
  adopt(gpu: SessionGpu): void {
    this.current = gpu;
    this.freed = false;
    createOrRefreshLiveMaterial(this.current, this.live, this.inputs.policy.blend, this.inputs.policy.levelRule);
    this.warmRelease();
  }

  // Frees the GPU set once; safe when the context is already gone. The ledger starts again from zero.
  // `dispose` clears the ledger again, because a rebuild in flight may have recorded allocations after the set was freed.
  discard(): void {
    if (this.freed) return;
    this.freed = true;
    try {
      this.current.dispose();
    } catch {
      // The context may already be lost; the objects are gone with it.
    }
    this.inputs.ledger.clear();
  }

  dispose(): void {
    this.discard();
    this.inputs.ledger.clear();
    this.live.dispose();
  }
}

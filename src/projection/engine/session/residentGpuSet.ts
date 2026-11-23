import type { BufferGeometry, IUniform, ShaderMaterial, Texture, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { bakeTexture, type BakeResult } from '../reproject/bakeTexture';
import type { ImageSource } from '../reproject/imageSource';
import { computeCoverageMask } from '../reproject/coverageMask';
import { buildDebugProjection, type DebugProjection } from '../reproject/debugProjection';
import { LayerCoverageMaterials } from '../reproject/layerCoverageMaterial';
import { computeCutCos } from '../reproject/maxAngle';
import { createWeightShareMaterial, renderLayerWeightShare } from '../reproject/renderLayerWeightShare';
import type { BrushMaps } from '../weights/brushMaps';
import { LAYER_COUNT } from '../weights/layerValues';
import type { OverlapTable } from '../weights/overlapTable';
import { stampBrush, type BrushStamp } from '../weights/stampBrush';
import type { TileKey } from '../weights/undoStack';
import type { PaletteColours } from '../reproject/paletteSnap';
import { ExistingView } from './existingView';
import { createUnderlayTexture, trackUnderlay } from './maskUnderlay';
import type { SetPolicy } from './setPolicy';
import { buildSessionGpu, createOrRefreshLiveMaterial, type SessionGpu } from './buildSessionResources';
import type { BrushTileRecord } from './sessionTypes';

const DEBUG_SIZE_PX = 1024;
const OK: Result<void> = { ok: true, value: undefined };

function closeCachedMask(cache: { bitmap: Promise<Result<ImageBitmap>> } | undefined): void {
  void cache?.bitmap.then((mask) => {
    if (mask.ok) mask.value.close();
  });
}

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
  policy: Pick<SetPolicy, 'blend' | 'fill'>; // the set kind's policy, fixed for the set's life
  palette?: ReadonlyArray<PaletteColours>; // a mask set's colours, kept for a rebuild after context loss
}

// What is resident on the GPU for one projection set (R35): the core resources, brush maps and aux base, the live blend material,
// the per-layer coverage materials, the debug view and the cached coverage mask, with the inputs a rebuild after context loss
// needs (R38). It owns the lifetime of all of it, the brush maps included (their contents outside a stroke belong to BrushMapStore),
// and is the only code that touches the raw GPU set. The live and coverage materials stay the same objects across a rebuild: the
// viewport holds them.
export class ResidentGpuSet {
  private current: SessionGpu;
  private freed = false; // `current` was released and not yet replaced
  private readonly live: ShaderMaterial;
  readonly existing: ExistingView; // R56, R57: the resident start image and the existing labels, with the display switch
  private readonly layerCoverage = new LayerCoverageMaterials();
  private debug: DebugProjection | undefined;
  private weightShare: ShaderMaterial | undefined; // R54: made on the first weight preview
  private maskCache: { sizePx: number; bitmap: Promise<Result<ImageBitmap>> } | undefined;
  private underlay: { texture: Texture; bitmap: ImageBitmap } | undefined; // mask-mode R9
  private readonly auxCameras: CameraRecord[];
  private readonly inputs: Omit<ResidentGpuInputs, 'gpu'>; // what a rebuild needs; the first GPU set is not kept here, so a rebuild lets it go

  constructor({ gpu, ...inputs }: ResidentGpuInputs) {
    this.inputs = inputs;
    this.current = gpu;
    this.live = createOrRefreshLiveMaterial(this.current, undefined, inputs.policy.blend);
    this.existing = new ExistingView(this.live, inputs.ledger);
    this.auxCameras = inputs.cameras.slice(LAYER_COUNT);
  }

  get liveMaterial(): ShaderMaterial {
    return this.live;
  }

  // What the viewport shows on the model now: the live blend, or the debug view while it is on.
  get displayMaterial(): ShaderMaterial {
    return this.debug?.material ?? this.live;
  }

  get debugOn(): boolean {
    return this.debug !== undefined;
  }

  // mask-mode R9: the albedo picture shown under the masks. False when it is too large (the opacity control then stays off).
  // The set keeps the picture for its life, so a rebuild after context loss shows it again.
  setUnderlay(bitmap: ImageBitmap): boolean {
    const texture = createUnderlayTexture(bitmap, this.inputs.renderer.capabilities?.maxTextureSize ?? Number.POSITIVE_INFINITY);
    if (!texture) {
      bitmap.close?.(); // the set owns the picture it was given, taken or not
      return false;
    }
    this.underlay?.texture.dispose();
    this.underlay?.bitmap.close?.();
    this.underlay = { texture, bitmap };
    trackUnderlay(this.inputs.ledger, bitmap);
    this.live.uniforms.uUnderlay!.value = texture;
    return true;
  }

  get hasUnderlay(): boolean {
    return this.underlay !== undefined;
  }

  // mask-mode R9: display only (the bake builds its own material with opacity 1). Without an underlay it does nothing.
  setMaskOpacity(value: number): void {
    if (this.underlay) this.live.uniforms.uMaskOpacity!.value = value;
  }

  get memoryMiB(): number {
    return this.inputs.ledger.totalMiB;
  }

  // The brush maps as they are now; a rebuild replaces them, so callers ask each time and keep nothing.
  get brushMaps(): BrushMaps {
    return this.current.brush;
  }

  // The 6x6 overlap table measured at entry; it does not depend on the GPU or on layer values.
  get overlap(): OverlapTable {
    return this.current.overlap;
  }

  // Mode R16: the material that shows every texel layer `layer` can see at one brightness. The same material every time.
  layerCoverageMaterial(layer: number): ShaderMaterial {
    return this.layerCoverage.materialFor(this.current.core, layer);
  }

  // R54: one layer's share of the live blend as a grey square picture in its image space. The share material is made on the first
  // request (it holds no texture and shares the live material's uniforms) and freed with the set; the render target lives for the call.
  layerWeightShare(layer: number, sizePx: number): Promise<Result<ImageBitmap>> {
    const { renderer, geometry, cameras, ledger } = this.inputs;
    this.weightShare ??= createWeightShareMaterial(this.live);
    return renderLayerWeightShare(renderer, geometry, this.weightShare, cameras[layer]!, layer, sizePx, ledger);
  }

  // R55: one write to the shared uniform moves the live blend, the coverage flash, the weight preview, the brush stamps and the bake. What
  // was drawn once and kept (the cached coverage mask and the debug view) is made again.
  setMaxAngle(maxAngleDeg: number): void {
    this.inputs.cutCos.value = computeCutCos(maxAngleDeg);
    closeCachedMask(this.maskCache);
    this.maskCache = undefined;
    if (this.debug) this.buildDebug();
  }

  // R24, R25, R27: one stamp into the brush maps; the tiles it changed.
  stamp(stamp: BrushStamp, active: boolean[], layerValues: number[], captureBefore: (keys: TileKey[]) => void, enabled?: boolean[]): TileKey[] {
    return stampBrush(this.inputs.renderer, this.current.brush, this.current.core, stamp, active, layerValues, captureBefore, enabled);
  }

  // R30: the blend of the six layers (with their brushes and the aux base) written into a texture of sizePx.
  // Asynchronous so the session stays in `baking` across at least one await, as the contract has it.
  // R56: the start is the resident start image when it is the bake's size (read in place), else none; a bake of another size starts from opaque black.
  async bake(layerValues: number[], sizePx: number, hooks: ProgressHooks, options: { fill?: boolean; hiddenTexels?: Uint8Array | null } = {}): Promise<Result<BakeResult>> {
    const { renderer, geometry, ledger } = this.inputs;
    const start = this.existing.startAtSize(sizePx) ?? undefined;
    return bakeTexture(renderer, geometry, this.current.core, this.current.aux.target.texture, layerValues, sizePx, ledger, hooks, this.current.brush, this.inputs.policy, {
      ...(options.fill === undefined ? {} : { fill: options.fill }),
      ...(options.hiddenTexels === undefined ? {} : { hiddenTexels: options.hiddenTexels }),
      ...(start === undefined ? {} : { start }),
    });
  }

  // R32: the debug view on or off; asking for what is already so changes nothing.
  setDebug(on: boolean): Result<void> {
    if (on === this.debugOn) return OK;
    if (!on) {
      this.debug?.dispose();
      this.debug = undefined;
      return OK;
    }
    const built = this.buildDebug();
    if (built.ok) this.existing.setOn(false); // R57: the two views never show together
    return built;
  }

  // R33: UV-space image of the texels any camera can see. Computed on the first request for a size and kept; every caller gets its own copy.
  async coverageMask(sizePx: number): Promise<Result<ImageBitmap>> {
    const { renderer, geometry, ledger } = this.inputs;
    if (!this.maskCache || this.maskCache.sizePx !== sizePx) {
      closeCachedMask(this.maskCache);
      this.maskCache = { sizePx, bitmap: computeCoverageMask(renderer, geometry, this.current.core, this.auxCameras, sizePx, ledger) };
    }
    const cache = this.maskCache;
    const mask = await cache.bitmap;
    if (!mask.ok) {
      if (this.maskCache === cache) this.maskCache = undefined;
      return mask;
    }
    try {
      return { ok: true, value: await createImageBitmap(mask.value) };
    } catch (error) {
      return engineFailure('internal', 'The coverage mask could not be copied.', error);
    }
  }

  // R38, first half of a rebuild: frees the current GPU set and builds a new one from the original inputs and the given brush
  // tiles. Nothing points at the new set until adopt(); a failed build leaves the old one freed (the session stays in `rebuilding`).
  async buildReplacement(brushTiles: BrushTileRecord[], hooks: ProgressHooks): Promise<Result<SessionGpu>> {
    const { renderer, geometry, cameras, images, atlases, ledger, palette, cutCos } = this.inputs;
    this.discard();
    return buildSessionGpu(renderer, { geometry, cameras, images, atlases, brushTiles, cutCos, ...(palette ? { palette } : {}), overlap: this.current.overlap }, ledger, hooks);
  }

  // R38, second half: the new set replaces the old one; the live and coverage materials are pointed at it, and the debug view
  // is built again if it was on (its Result is not reported, as before).
  adopt(gpu: SessionGpu): void {
    this.current = gpu;
    this.freed = false;
    createOrRefreshLiveMaterial(this.current, this.live, this.inputs.policy.blend);
    if (this.underlay) trackUnderlay(this.inputs.ledger, this.underlay.bitmap); // discard() cleared the ledger
    this.layerCoverage.refresh(this.current.core);
    if (this.debug) this.buildDebug();
  }

  // Frees the GPU set and the debug view once; safe when the context is already gone. The ledger starts again from zero.
  // `dispose` clears the ledger again, because a rebuild in flight may have recorded allocations after the set was freed.
  discard(): void {
    if (this.freed) return;
    this.freed = true;
    try {
      this.debug?.dispose();
      this.current.dispose();
    } catch {
      // The context may already be lost; the objects are gone with it.
    }
    this.inputs.ledger.clear();
  }

  dispose(): void {
    this.discard();
    this.inputs.ledger.clear();
    this.debug = undefined;
    this.existing.dispose();
    this.live.dispose();
    this.underlay?.texture.dispose();
    this.underlay?.bitmap.close?.();
    this.underlay = undefined;
    this.weightShare?.dispose();
    this.weightShare = undefined;
    this.layerCoverage.dispose();
    closeCachedMask(this.maskCache);
    this.maskCache = undefined;
  }

  private buildDebug(): Result<void> {
    const { renderer, geometry, ledger } = this.inputs;
    this.debug?.dispose();
    this.debug = undefined;
    const built = buildDebugProjection(renderer, geometry, this.current.core, this.auxCameras, DEBUG_SIZE_PX, ledger);
    if (!built.ok) return built;
    this.debug = built.value;
    return OK;
  }
}

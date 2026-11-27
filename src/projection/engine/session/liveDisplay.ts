import type { BufferGeometry, IUniform, ShaderMaterial, Texture, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { CameraRecord } from '../capture/captureTypes';
import { engineFailure, type Result } from '../errors';
import { computeCoverageMask } from '../reproject/coverageMask';
import { buildDebugProjection, type DebugProjection } from '../reproject/debugProjection';
import { LayerCoverageMaterials } from '../reproject/layerCoverageMaterial';
import { computeCutCos } from '../reproject/maxAngle';
import { createWeightShareMaterial, renderLayerWeightShare } from '../reproject/renderLayerWeightShare';
import { LAYER_COUNT } from '../weights/layerValues';
import type { ExistingLabels } from './existingLabels';
import { ExistingView } from './existingView';
import { createUnderlayTexture, trackUnderlay } from './maskUnderlay';
import type { ResidentGpuSet } from './residentGpuSet';

const DEBUG_SIZE_PX = 1024;
const OK: Result<void> = { ok: true, value: undefined };

function closeCachedMask(cache: { bitmap: Promise<Result<ImageBitmap>> } | undefined): void {
  void cache?.bitmap.then((mask) => {
    if (mask.ok) mask.value.close();
  });
}

interface LiveDisplayInputs {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  cameras: CameraRecord[]; // core 0-5 in layer order, then aux
  ledger: AllocationLedger; // the set's ledger
  cutCos: IUniform<number>; // R55: the max-angle uniform every material of the set shares
}

// Everything made from the resident GPU set only to look at it: the underlay, the existing view and its labels, the debug view,
// the cached coverage mask, the weight share material and the per-layer coverage materials. The core resources and the live
// material are asked of the set on every use, so a rebuild after context loss is picked up (the live material itself is the same
// object for the life of the set). A rebuild is releaseForRebuild(), the set's own rebuild, then refreshAfterRebuild().
export class LiveDisplay {
  private readonly existing: ExistingView; // R56, R57: the resident start image and the existing labels, with the display switch
  private readonly layerCoverage = new LayerCoverageMaterials();
  private debug: DebugProjection | undefined;
  private released = false; // the debug view was freed and the set not yet rebuilt
  private weightShare: ShaderMaterial | undefined; // R54: made on the first weight preview
  private maskCache: { sizePx: number; bitmap: Promise<Result<ImageBitmap>> } | undefined;
  private underlay: { texture: Texture; bitmap: ImageBitmap } | undefined; // mask-mode R9
  private readonly auxCameras: CameraRecord[];

  constructor(
    private readonly set: ResidentGpuSet,
    private readonly inputs: LiveDisplayInputs,
  ) {
    this.existing = new ExistingView(set.liveMaterial, inputs.ledger);
    this.auxCameras = inputs.cameras.slice(LAYER_COUNT);
  }

  // What the viewport shows on the model now: the live blend, or the debug view while it is on.
  get material(): ShaderMaterial {
    return this.debug?.material ?? this.set.liveMaterial;
  }

  get debugOn(): boolean {
    return this.debug !== undefined;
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

  get existingOn(): boolean {
    return this.existing.isOn;
  }

  get existingAvailable(): boolean {
    return this.existing.isAvailable;
  }

  setExistingView(on: boolean): void {
    this.existing.setOn(on);
  }

  setStart(image: Uint8ClampedArray | null, sizePx: number): Result<void> {
    return this.existing.setStart(image, sizePx);
  }

  setLabels(input: ExistingLabels | null, sizePx: number): Result<void> {
    return this.existing.setLabels(input, sizePx);
  }

  // R56: what a bake of this size starts from: the resident start image at that size, or null when there is none.
  startAtSize(sizePx: number): Uint8ClampedArray | null {
    return this.existing.startAtSize(sizePx);
  }

  // mask-mode R9: the albedo picture shown under the masks. False when it is too large (the opacity control then stays off).
  // The picture is kept for the life of the set, so a rebuild after context loss shows it again.
  setUnderlay(bitmap: ImageBitmap): boolean {
    const texture = createUnderlayTexture(bitmap, this.inputs.renderer.capabilities?.maxTextureSize ?? Number.POSITIVE_INFINITY);
    if (!texture) {
      bitmap.close?.(); // the display owns the picture it was given, taken or not
      return false;
    }
    this.underlay?.texture.dispose();
    this.underlay?.bitmap.close?.();
    this.underlay = { texture, bitmap };
    trackUnderlay(this.inputs.ledger, bitmap);
    this.set.liveMaterial.uniforms.uUnderlay!.value = texture;
    return true;
  }

  get hasUnderlay(): boolean {
    return this.underlay !== undefined;
  }

  // mask-mode R9: display only (the bake builds its own material with opacity 1). Without an underlay it does nothing.
  setMaskOpacity(value: number): void {
    if (this.underlay) this.set.liveMaterial.uniforms.uMaskOpacity!.value = value;
  }

  // R55: one write to the shared uniform moves the live blend, the coverage flash, the weight preview, the brush stamps and the bake. What
  // was drawn once and kept (the cached coverage mask and the debug view) is made again.
  setMaxAngle(maxAngleDeg: number): void {
    this.inputs.cutCos.value = computeCutCos(maxAngleDeg);
    closeCachedMask(this.maskCache);
    this.maskCache = undefined;
    if (this.debug) this.buildDebug();
  }

  // Mode R16: the material that shows every texel layer `layer` can see at one brightness. The same material every time.
  layerCoverageMaterial(layer: number): ShaderMaterial {
    return this.layerCoverage.materialFor(this.set.core, layer);
  }

  // R54: one layer's share of the live blend as a grey square picture in its image space. The share material is made on the first
  // request (it holds no texture and shares the live material's uniforms) and freed by dispose(); the render target lives for the call.
  layerWeightShare(layer: number, sizePx: number): Promise<Result<ImageBitmap>> {
    const { renderer, geometry, cameras, ledger } = this.inputs;
    this.weightShare ??= createWeightShareMaterial(this.set.liveMaterial);
    return renderLayerWeightShare(renderer, geometry, this.weightShare, cameras[layer]!, layer, sizePx, ledger);
  }

  // R33: UV-space image of the texels any camera can see. Computed on the first request for a size and kept; every caller gets its own copy.
  async coverageMask(sizePx: number): Promise<Result<ImageBitmap>> {
    const { renderer, geometry, ledger } = this.inputs;
    if (!this.maskCache || this.maskCache.sizePx !== sizePx) {
      closeCachedMask(this.maskCache);
      this.maskCache = { sizePx, bitmap: computeCoverageMask(renderer, geometry, this.set.core, this.auxCameras, sizePx, ledger) };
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

  // Before the GPU set is freed: frees the debug view once. It stays on, so refreshAfterRebuild() builds it again. Safe when the
  // context is already gone.
  releaseForRebuild(): void {
    if (this.released) return;
    this.released = true;
    try {
      this.debug?.dispose();
    } catch {
      // The context may already be lost; the objects are gone with it.
    }
  }

  // After the set has adopted its replacement: the underlay is counted again (freeing the old set cleared the ledger), the
  // coverage materials read the new maps and the debug view is built again if it was on (its Result is not reported).
  refreshAfterRebuild(): void {
    this.released = false;
    if (this.underlay) trackUnderlay(this.inputs.ledger, this.underlay.bitmap);
    this.layerCoverage.refresh(this.set.core);
    if (this.debug) this.buildDebug();
  }

  dispose(): void {
    this.releaseForRebuild();
    this.debug = undefined;
    this.existing.dispose();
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
    const built = buildDebugProjection(renderer, geometry, this.set.core, this.auxCameras, DEBUG_SIZE_PX, ledger);
    if (!built.ok) return built;
    this.debug = built.value;
    return OK;
  }
}

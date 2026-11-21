import {
  Color,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  RGBAFormat,
  Scene,
  type ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderTarget,
  type BufferGeometry,
  type IUniform,
  type WebGLRenderer,
} from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { EngineError, Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { decideAuxSkip, markUsableAsCovered } from './auxSkipRule';
import { buildDepthMaps } from './buildDepthMaps';
import type { CoreResources } from './buildCoreResources';
import { buildReachMaps } from './buildReachMaps';
import { computeTileDestination } from './computeTileDestination';
import { createCameraUniforms, createUnlimitedLayerUniforms } from './layerUniforms';
import { readTileSquarePx } from './cameraTile';
import { createImageCursor, type ImageSource } from './imageSource';
import { readTileBottomUp } from './readTileBottomUp';
import { AUX_BASE_SIZE_PX, AUX_VIEW_WEIGHT, SHARPNESS_EXPONENT } from './reprojectParams';
import auxViewFragment from './shaders/auxView.frag.glsl?raw';
import coreCoverageFragment from './shaders/coreCoverage.frag.glsl?raw';
import { createUvMaterial } from './uvPassMaterial';

export interface AuxViewRecord {
  cameraId: string;
  usableTexels: number;
  alreadyCoveredPct: number;
  skipped: boolean;
}

// The one resident aux accumulation (R16): UV space, RGBA16F, rgb = sum of weight * colour, a = sum of weight.
export interface AuxBaseResources {
  target: WebGLRenderTarget;
  sizePx: number;
  views: AuxViewRecord[]; // in selection order, skipped ones included
  dispose(): void;
}

interface AuxBaseOptions {
  sizePx?: number; // T, default 2048
}

const FLAGS_LEDGER_NAME = 'aux flags (transient)';
const VIEW_LEDGER_NAMES = ['aux tile (transient)', 'aux depth (transient)', 'aux reach (transient)'];

// The aux views that have an image, grouped by image (in the order the images first appear) so each image is opened once.
const orderByImage = (cameras: CameraRecord[]): CameraRecord[] => {
  const withImage = cameras.filter((camera) => camera.imageIndex !== null);
  return [...new Set(withImage.map((camera) => camera.imageIndex))].flatMap((index) => withImage.filter((camera) => camera.imageIndex === index));
};

const aborted: Result<never> = { ok: false, error: { code: 'aborted', message: 'Entering projection mode was cancelled.' } };

function failedWith(error: unknown): Result<never> {
  const detail = error instanceof Error ? error.message : String(error);
  return { ok: false, error: { code: 'internal', message: 'The auxiliary views could not be accumulated.', detail } satisfies EngineError };
}

// R16, R17, R42: accumulates the aux views into one UV-space base, one view at a time. Each view's depth map, reach map and
// tile are freed before the next. A view is skipped when more than 99% of its usable texels are already covered by the core
// layers or an earlier aux view. `auxCameras` are the cameras after the six core ones; each reads its tile from the image it
// names (custom R23) and `atlases` say the square side every tile was laid out at. Images are opened one at a time, once each,
// and closed after their views (custom R24); with no aux views none is opened.
export async function accumulateAuxBase(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  auxCameras: CameraRecord[],
  atlases: AtlasRecord[],
  source: ImageSource,
  ledger: AllocationLedger,
  options: AuxBaseOptions = {},
  hooks: ProgressHooks = {},
): Promise<Result<AuxBaseResources>> {
  if (hooks.signal?.aborted) return aborted;
  const sizePx = options.sizePx ?? AUX_BASE_SIZE_PX;
  const ordered = orderByImage(auxCameras);
  const cursor = createImageCursor(source);

  const accumulation = new WebGLRenderTarget(sizePx, sizePx, {
    type: HalfFloatType,
    format: RGBAFormat,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  const flags = new WebGLRenderTarget(sizePx, sizePx, {
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  ledger.track('aux base', { width: sizePx, height: sizePx, format: 'RGBA16F' });
  ledger.track(FLAGS_LEDGER_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });

  const scene = new Scene();
  const mesh = new Mesh(geometry, undefined);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  const flagBytes = new Uint8Array(sizePx * sizePx * 4);

  const draw = (material: ShaderMaterial, target: WebGLRenderTarget, clear: boolean): void => {
    mesh.material = material;
    renderer.setRenderTarget(target);
    if (clear) renderer.clear();
    renderer.render(scene, camera);
  };
  const readFlags = (): Uint8Array => {
    renderer.readRenderTargetPixels(flags, 0, 0, sizePx, sizePx, flagBytes);
    const out = new Uint8Array(sizePx * sizePx);
    for (let i = 0; i < out.length; i += 1) out[i] = flagBytes[i * 4]! > 127 ? 1 : 0;
    return out;
  };

  const views: AuxViewRecord[] = [];
  let failure: Result<never> | undefined;
  try {
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(accumulation);
    renderer.clear();

    // Texels a core layer already reaches. Without the set's max angle (R55): the aux base is built once and not rebuilt when the angle changes.
    const coverageMaterial = createUvMaterial(coreCoverageFragment, createUnlimitedLayerUniforms(core), false);
    try {
      draw(coverageMaterial, flags, true);
    } finally {
      coverageMaterial.dispose();
    }
    const covered = readFlags();

    for (let k = 0; k < ordered.length; k += 1) {
      if (hooks.signal?.aborted) {
        failure = aborted;
        break;
      }
      const record = ordered[k]!;
      const image = await cursor.open(record.imageIndex!);
      if (!image.ok) {
        failure = image;
        break;
      }
      const bitmap = image.value;
      const owned: { dispose(): void }[] = [];
      try {
        const depth = buildDepthMaps(renderer, geometry, [record], core.mapSizePx, ledger, {}, 'aux depth (transient)');
        if (!depth.ok) {
          failure = depth;
          break;
        }
        owned.push(depth.value.texture);
        const reach = buildReachMaps(depth.value.layers, core.mapSizePx, ledger, 'aux reach (transient)');
        owned.push(reach);

        // The tile is padded back to the camera's full square (n_a, scaled to the returned image) so its uv covers the whole tile.
        const squarePx = readTileSquarePx(record, atlases);
        const tilePx = Math.max(1, Math.round((squarePx * bitmap.width) / atlases[record.imageIndex!]!.canvas.width));
        const tileBytes = new Uint8Array(tilePx * tilePx * 4);
        const tileContext = new OffscreenCanvas(tilePx, tilePx).getContext('2d', { willReadFrequently: true })!;
        readTileBottomUp(tileContext, bitmap, record.cropRect, computeTileDestination(record.trimRect, squarePx, tilePx), tilePx, tileBytes, 0);
        const tile = new DataTexture(tileBytes, tilePx, tilePx, RGBAFormat, UnsignedByteType);
        tile.colorSpace = SRGBColorSpace;
        tile.minFilter = LinearFilter;
        tile.magFilter = LinearFilter;
        tile.generateMipmaps = false;
        tile.needsUpdate = true;
        owned.push(tile);
        ledger.track('aux tile (transient)', { width: tilePx, height: tilePx, format: 'RGBA8' });

        const uniforms: Record<string, IUniform> = {
          ...createCameraUniforms([record], depth.value.texture, reach, core.mapSizePx),
          uAuxTile: { value: tile },
          uTileSize: { value: tilePx },
          uAuxWeight: { value: AUX_VIEW_WEIGHT },
          uSharp: { value: SHARPNESS_EXPONENT },
          uFlagOnly: { value: 1 },
        };
        const flagMaterial = createUvMaterial(auxViewFragment, uniforms, false);
        owned.push(flagMaterial);
        const accumulateMaterial = createUvMaterial(auxViewFragment, { ...uniforms, uFlagOnly: { value: 0 } }, true);
        owned.push(accumulateMaterial);

        draw(flagMaterial, flags, true);
        const usable = readFlags();
        const decision = decideAuxSkip(usable, covered);
        if (!decision.skipped) {
          draw(accumulateMaterial, accumulation, false);
          markUsableAsCovered(usable, covered);
        }
        views.push({
          cameraId: record.id,
          usableTexels: decision.usableTexels,
          alreadyCoveredPct: decision.alreadyCoveredPct,
          skipped: decision.skipped,
        });
      } finally {
        for (const resource of owned) resource.dispose();
        for (const name of VIEW_LEDGER_NAMES) ledger.untrack(name);
      }
      hooks.onProgress?.({ phase: 'Building the aux base', fraction: (k + 1) / ordered.length });
    }
  } catch (error) {
    failure = failedWith(error);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderer.autoClear = previousAutoClear;
    flags.dispose();
    ledger.untrack(FLAGS_LEDGER_NAME);
    cursor.release();
  }

  if (failure) {
    accumulation.dispose();
    ledger.untrack('aux base');
    return failure;
  }
  return {
    ok: true,
    value: {
      target: accumulation,
      sizePx,
      views,
      dispose() {
        accumulation.dispose();
        ledger.untrack('aux base');
      },
    },
  };
}

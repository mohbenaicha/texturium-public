import { Color, Mesh, NearestFilter, OrthographicCamera, RGBAFormat, Scene, UnsignedByteType, WebGLRenderTarget, type BufferGeometry, type WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { LAYER_COUNT } from '../weights/layerValues';
import { createEmptyOverlapTable, type OverlapTable } from '../weights/overlapTable';
import type { CoreResources } from './buildCoreResources';
import { createUnlimitedLayerUniforms } from './layerUniforms';
import { SHARPNESS_EXPONENT } from './reprojectParams';
import overlapWeightsFragment from './shaders/overlapWeights.frag.glsl?raw';
import { createUvMaterial } from './uvPassMaterial';

export const OVERLAP_SIZE_PX = 1024;
const TARGET_NAME = 'overlap pass (transient)';
const LAYERS_PER_PASS = 4; // one layer per colour channel
const BYTE_MAX = 255;

// R43: the 6 x 6 overlap table of the core layers, measured in UV texels at 1024 x 1024 with the blend's own visibility test.
// Two passes (layers 0-3, then 4-5) share one transient RGBA8 target; the table is the only thing kept.
export function measureOverlap(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
): Result<OverlapTable> {
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  if (hooks.signal?.aborted) return { ok: false, error: { code: 'aborted', message: 'The overlap measurement was cancelled.' } };

  const texels = OVERLAP_SIZE_PX * OVERLAP_SIZE_PX;
  const target = new WebGLRenderTarget(OVERLAP_SIZE_PX, OVERLAP_SIZE_PX, {
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  ledger.track(TARGET_NAME, { width: OVERLAP_SIZE_PX, height: OVERLAP_SIZE_PX, format: 'RGBA8' });

  // Without the set's max angle (R55): the table is measured once at entry and kept when the angle changes.
  const uniforms = { ...createUnlimitedLayerUniforms(core), uFirstLayer: { value: 0 }, uSharp: { value: SHARPNESS_EXPONENT } };
  const material = createUvMaterial(overlapWeightsFragment, uniforms, false);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();

  const seen = new Uint8Array(LAYER_COUNT * texels); // G * 255 of each layer at each texel, layer-major; 0 = not seen
  const pass = new Uint8Array(texels * 4);
  try {
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    for (let first = 0; first < LAYER_COUNT; first += LAYERS_PER_PASS) {
      uniforms.uFirstLayer.value = first;
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, OVERLAP_SIZE_PX, OVERLAP_SIZE_PX, pass);
      for (let k = 0; k < LAYERS_PER_PASS && first + k < LAYER_COUNT; k += 1) {
        const layer = seen.subarray((first + k) * texels, (first + k + 1) * texels);
        for (let t = 0; t < texels; t += 1) layer[t] = pass[t * 4 + k]!;
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: { code: 'internal', message: 'The layer overlap could not be measured.', detail: error instanceof Error ? error.message : String(error) },
    };
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
    ledger.untrack(TARGET_NAME);
  }

  const table = createEmptyOverlapTable();
  const sums = Array.from({ length: LAYER_COUNT }, () => new Float64Array(LAYER_COUNT));
  for (let t = 0; t < texels; t += 1) {
    for (let i = 0; i < LAYER_COUNT; i += 1) {
      const gi = seen[i * texels + t]!;
      if (gi === 0) continue;
      for (let j = i; j < LAYER_COUNT; j += 1) {
        const gj = seen[j * texels + t]!;
        if (gj === 0) continue;
        table.area[i]![j]! += 1;
        sums[i]![j]! += gi;
        if (j !== i) {
          table.area[j]![i]! += 1;
          sums[j]![i]! += gj;
        }
      }
    }
  }
  for (let i = 0; i < LAYER_COUNT; i += 1) {
    for (let j = 0; j < LAYER_COUNT; j += 1) {
      const shared = table.area[i]![j]!;
      table.meanG[i]![j] = shared > 0 ? sums[i]![j]! / shared / BYTE_MAX : 0;
    }
  }
  return { ok: true, value: table };
}

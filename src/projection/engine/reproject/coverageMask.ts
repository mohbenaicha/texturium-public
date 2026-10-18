import type { BufferGeometry, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { CoreResources } from './buildCoreResources';
import { renderViewCoverage } from './renderViewCoverage';

const WHITE_THRESHOLD = 127;

// R33: a UV-space image of the texels any core or aux camera can see, white where seen and black elsewhere, all opaque.
// Same reach rule and shader code as the debug projection. Row 0 is the top of the UV square (v = 1), like any image.
// The GPU target exists only while this runs; the returned bitmap is plain CPU-side image data.
export async function computeCoverageMask(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  auxCameras: RigCameraRecord[],
  sizePx: number,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
): Promise<Result<ImageBitmap>> {
  const coverage = renderViewCoverage(renderer, geometry, core, auxCameras, sizePx, ledger, { ledgerName: 'coverage mask (transient)', format: 'RGBA8' }, hooks);
  if (!coverage.ok) return coverage;

  const image = new Uint8ClampedArray(sizePx * sizePx * 4);
  try {
    const readback = new Uint8Array(sizePx * sizePx * 4);
    renderer.readRenderTargetPixels(coverage.value.target, 0, 0, sizePx, sizePx, readback);
    for (let row = 0; row < sizePx; row += 1) {
      const imageRow = sizePx - 1 - row;
      for (let x = 0; x < sizePx; x += 1) {
        const value = readback[(row * sizePx + x) * 4]! > WHITE_THRESHOLD ? 255 : 0;
        image.fill(value, (imageRow * sizePx + x) * 4, (imageRow * sizePx + x) * 4 + 3);
        image[(imageRow * sizePx + x) * 4 + 3] = 255;
      }
    }
  } catch (error) {
    return { ok: false, error: { code: 'internal', message: 'The coverage mask could not be read back.', detail: error instanceof Error ? error.message : String(error) } };
  } finally {
    coverage.value.dispose();
  }
  try {
    return { ok: true, value: await createImageBitmap(new ImageData(image, sizePx, sizePx)) };
  } catch (error) {
    return { ok: false, error: { code: 'internal', message: 'The coverage mask image could not be created.', detail: error instanceof Error ? error.message : String(error) } };
  }
}

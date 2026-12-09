import type { BufferGeometry, DataArrayTexture, IUniform, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { RigCameraRecord } from '../rig/rigTypes';
import { buildDepthMaps } from './buildDepthMaps';
import { buildReachMaps } from './buildReachMaps';
import { createCameraUniforms } from './layerUniforms';
import { SHARPNESS_EXPONENT } from './reprojectParams';

interface AuxViewInputs {
  uniforms: Record<string, IUniform>; // camera, depth, reach and sharpness; the caller adds the uniforms of its own pass
  dispose(): void; // frees the depth and reach textures
}

// R16, R33: what auxView.frag.glsl needs to decide which texels one aux view reaches, built the same way for the aux base and
// the coverage. The depth and reach maps are recorded in the ledger under `ledgerNames`; the caller untracks those names, in
// its own order, after dispose().
export function createAuxViewInputs(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  record: RigCameraRecord,
  mapSizePx: number,
  ledger: AllocationLedger,
  ledgerNames: { depth: string; reach: string },
): Result<AuxViewInputs> {
  const depth = buildDepthMaps(renderer, geometry, [record], mapSizePx, ledger, {}, ledgerNames.depth);
  if (!depth.ok) return depth;
  const textures: DataArrayTexture[] = [depth.value.texture];
  const dispose = (): void => {
    for (const texture of textures) texture.dispose();
  };
  try {
    const reach = buildReachMaps(depth.value.layers, mapSizePx, ledger, ledgerNames.reach);
    textures.push(reach);
    const uniforms: Record<string, IUniform> = {
      ...createCameraUniforms([record], depth.value.texture, reach, mapSizePx),
      uSharp: { value: SHARPNESS_EXPONENT },
    };
    return { ok: true, value: { uniforms, dispose } };
  } catch (error) {
    dispose();
    throw error;
  }
}

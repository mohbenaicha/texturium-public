import { DataArrayTexture, NearestFilter, RedFormat, UnsignedByteType } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import { computeReachMap } from './computeReachMap';
import { releaseDataAfterUpload } from './releaseDataAfterUpload';

// R44: one 8-bit reach map per layer in a texture array, built once from the layers' depth maps.
export function buildReachMaps(
  depthLayers: Float32Array[],
  sizePx: number,
  ledger: AllocationLedger,
  ledgerName = 'reach maps',
  seesNothing: readonly boolean[] = [], // R15: a layer marked true (a camera with no image, custom R22) keeps reach 0 everywhere, so the blend never counts it as reaching a texel
): DataArrayTexture {
  const data = new Uint8Array(depthLayers.length * sizePx * sizePx);
  depthLayers.forEach((depth, layer) => {
    if (!seesNothing[layer]) data.set(computeReachMap(depth, sizePx), layer * sizePx * sizePx);
  });
  const texture = new DataArrayTexture(data, sizePx, sizePx, depthLayers.length);
  texture.format = RedFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  releaseDataAfterUpload(texture);
  texture.needsUpdate = true;
  ledger.track(ledgerName, { width: sizePx, height: sizePx, layers: depthLayers.length, format: 'R8' });
  return texture;
}

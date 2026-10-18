import { WebGLRenderer } from 'three';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { buildDepthMaps } from '../../src/projection/engine/reproject/buildDepthMaps';
import { createSphereModel } from '../support/sphereModel';

export interface DepthStorageComparison {
  ok: boolean;
  errorCode?: string;
  layerCount?: number;
  texelCount?: number;
  maxAbsDifference?: number;
  backgroundMismatches?: number; // texels that are background (1) in one path and not in the other
  coveredTexels?: number; // texels with a surface in the float path, to show the comparison is not empty
}

// R14, R37: builds the core depth maps of a sphere through the float target and through the packed 8-bit bytes (the
// fallback for GPUs without float render targets) and compares them texel by texel.
export function compareDepthStorage(sizePx: number): DepthStorageComparison {
  const model = createSphereModel();
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const cameras = chosen.value.cameras.slice(0, 6);
    const floatMaps = buildDepthMaps(renderer, model.geometry, cameras, sizePx, new AllocationLedger(), {}, 'depth maps', 'float-target');
    if (!floatMaps.ok) return { ok: false, errorCode: floatMaps.error.code };
    const packedMaps = buildDepthMaps(renderer, model.geometry, cameras, sizePx, new AllocationLedger(), {}, 'depth maps', 'packed-bytes');
    if (!packedMaps.ok) return { ok: false, errorCode: packedMaps.error.code };

    let maxAbsDifference = 0;
    let backgroundMismatches = 0;
    let coveredTexels = 0;
    floatMaps.value.layers.forEach((layer, index) => {
      const other = packedMaps.value.layers[index]!;
      for (let i = 0; i < layer.length; i += 1) {
        maxAbsDifference = Math.max(maxAbsDifference, Math.abs(layer[i]! - other[i]!));
        const a = layer[i]! >= 1;
        if (a !== other[i]! >= 1) backgroundMismatches += 1;
        if (!a) coveredTexels += 1;
      }
    });
    floatMaps.value.texture.dispose();
    packedMaps.value.texture.dispose();
    return {
      ok: true,
      layerCount: floatMaps.value.layers.length,
      texelCount: sizePx * sizePx * floatMaps.value.layers.length,
      maxAbsDifference,
      backgroundMismatches,
      coveredTexels,
    };
  } finally {
    renderer.dispose();
  }
}

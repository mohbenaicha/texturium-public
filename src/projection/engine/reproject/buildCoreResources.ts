import type { BufferGeometry, DataArrayTexture, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { RigCameraRecord } from '../rig/rigTypes';
import { buildDepthMaps } from './buildDepthMaps';
import { buildReachMaps } from './buildReachMaps';
import type { ReturnedImage } from './openReturnedImage';
import { computeColorSizePx, computeMapSizePx } from './reprojectParams';
import { uploadCoreAtlas } from './uploadCoreAtlas';

// The resident GPU data of the six core layers (R35, R44). One t x t layer per core camera in each array.
export interface CoreResources {
  coreAtlas: DataArrayTexture; // RGBA8 sRGB with mips
  depth: DataArrayTexture; // R32F normalised depth, 1 = background
  reach: DataArrayTexture; // R8 reach, 0 = invalid
  mapSizePx: number; // t, the side of the depth, reach and brush maps
  colorSizePx: number; // L, the side of each colour layer of the core atlas
  cameras: RigCameraRecord[]; // the six core cameras, in layer order
  dispose(): void;
}

// Builds the core atlas, depth maps and reach maps for the returned image. cameras is the captured atlas's camera list
// (core 0-5 first); the returned image has the atlas's layout (R49). Pass an already decoded bitmap to decode the image only
// once across the entry-time steps; the caller then closes it.
export async function buildCoreResources(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: CameraRecord[],
  returned: ReturnedImage,
  atlas: AtlasRecord,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
): Promise<Result<CoreResources>> {
  const mapSizePx = computeMapSizePx(atlas.sizePx);
  const core = cameras.slice(0, 6);

  const coreAtlas = await uploadCoreAtlas(returned, core, atlas, ledger);
  if (!coreAtlas.ok) return coreAtlas;
  hooks.onProgress?.({ phase: 'Uploading the core atlas', fraction: 1 });

  const depth = buildDepthMaps(renderer, geometry, core, mapSizePx, ledger, hooks);
  if (!depth.ok) {
    coreAtlas.value.dispose();
    ledger.untrack('core atlas');
    return depth;
  }
  const reach = buildReachMaps(depth.value.layers, mapSizePx, ledger);
  hooks.onProgress?.({ phase: 'Building reach maps', fraction: 1 });

  return {
    ok: true,
    value: {
      coreAtlas: coreAtlas.value,
      depth: depth.value.texture,
      reach,
      mapSizePx,
      colorSizePx: computeColorSizePx(atlas.squarePx),
      cameras: core,
      dispose() {
        coreAtlas.value.dispose();
        depth.value.texture.dispose();
        reach.dispose();
        for (const name of ['core atlas', 'depth maps', 'reach maps']) ledger.untrack(name);
      },
    },
  };
}

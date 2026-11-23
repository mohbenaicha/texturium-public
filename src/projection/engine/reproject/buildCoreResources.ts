import type { BufferGeometry, DataArrayTexture, IUniform, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import { atlasSidePx, type AtlasRecord, type CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { RigCameraRecord } from '../rig/rigTypes';
import { buildDepthMaps } from './buildDepthMaps';
import { buildReachMaps } from './buildReachMaps';
import type { ImageSource } from './imageSource';
import { computeMapSizePx } from './reprojectParams';
import type { PaletteColours } from './paletteSnap';
import { uploadCoreAtlas } from './uploadCoreAtlas';

// The resident GPU data of the six core layers (R35, R44). One t x t layer per core camera in each array.
export interface CoreResources {
  coreAtlas: DataArrayTexture; // RGBA8 sRGB with mips
  depth: DataArrayTexture; // R32F normalised depth, 1 = background
  reach: DataArrayTexture; // R8 reach, 0 = invalid
  mapSizePx: number; // t, the side of the depth, reach and brush maps
  colorSizePx: number; // L, the side of each colour layer of the core atlas
  cameras: RigCameraRecord[]; // the six core cameras, in layer order
  cutCos?: IUniform<number>; // R55: the set's `uCutCos`, owned by the session and shared by every material made from these resources; absent = no limit
  dispose(): void;
}

// Builds the core atlas, depth maps and reach maps for the set's images. cameras is the set's camera list (core 0-5 first); each
// image has its atlas's layout (R49). The maps' side follows the longest canvas side. A core camera with no image (custom R22)
// gets a cleared depth map, so its reach map is all zero: it is invalid everywhere and nothing reads it.
export async function buildCoreResources(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: CameraRecord[],
  source: ImageSource,
  atlases: AtlasRecord[],
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
  palette?: ReadonlyArray<PaletteColours>, // a mask set: the tiles are snapped to these colours on upload (mask-mode R10)
  cutCos?: IUniform<number>, // R55: the session's max-angle uniform, kept by the resources so a rebuild shares the same one
): Promise<Result<CoreResources>> {
  const mapSizePx = computeMapSizePx(Math.max(...atlases.map(atlasSidePx)));
  const core = cameras.slice(0, 6);

  const coreAtlas = await uploadCoreAtlas(source, core, atlases, ledger, renderer.capabilities?.maxTextureSize, hooks.signal, palette);
  if (!coreAtlas.ok) return coreAtlas;
  hooks.onProgress?.({ phase: 'Uploading the core atlas', fraction: 1 });

  const unassigned = core.map((camera) => camera.imageIndex === null);
  const depth = buildDepthMaps(renderer, geometry, core, mapSizePx, ledger, hooks, undefined, undefined, unassigned);
  if (!depth.ok) {
    coreAtlas.value.dispose();
    ledger.untrack('core atlas');
    return depth;
  }
  const reach = buildReachMaps(depth.value.layers, mapSizePx, ledger, undefined, unassigned);
  hooks.onProgress?.({ phase: 'Building reach maps', fraction: 1 });

  return {
    ok: true,
    value: {
      coreAtlas: coreAtlas.value,
      depth: depth.value.texture,
      reach,
      mapSizePx,
      colorSizePx: coreAtlas.value.image.width,
      cameras: core,
      ...(cutCos ? { cutCos } : {}),
      dispose() {
        coreAtlas.value.dispose();
        depth.value.texture.dispose();
        reach.dispose();
        for (const name of ['core atlas', 'depth maps', 'reach maps']) ledger.untrack(name);
      },
    },
  };
}

import type { BufferGeometry, Texture, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { accumulateAuxBase } from './accumulateAuxBase';
import type { CoreResources } from './buildCoreResources';
import { sourceFromSetImages, type ImageSource, type SetImages } from './imageSource';
import { AUX_BASE_SIZE_PX, MAX_BAKE_AUX_SIZE_PX } from './reprojectParams';
import { uploadCoreAtlas } from './uploadCoreAtlas';

const CORE_ATLAS_NAME = 'core atlas (transient)';

// What a bake needs of a resident set to give it its colour.
export interface BakeColourInput {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  cameras: CameraRecord[];
  atlases: AtlasRecord[];
  images: ImageSource;
  core: CoreResources;
  residentAuxBase: Texture;
  ledger: AllocationLedger;
}

// The colour one bake reads. `dispose` frees what was built for it and nothing resident.
export interface BakeColour {
  core: CoreResources;
  auxBase: Texture;
  dispose(): void;
}

// Engine R30, upscale R10, R11: the resident colour, or what a bake builds for itself. With `replacement` images (the set's, larger)
// temporary colour layers are made from them; depth and reach maps stay the resident ones. The close-up base is built anew from the
// images in use when the resident one would be too coarse: for a bake above its size, or from replacement images.
export async function buildBakeColour(input: BakeColourInput, sizePx: number, replacement: SetImages | undefined, hooks: ProgressHooks): Promise<Result<BakeColour>> {
  const { renderer, geometry, cameras, atlases, images, ledger } = input;
  if (replacement !== undefined && replacement.sizes.length !== images.sizes.length) {
    return engineFailure('internal', 'The replacement images do not match the images of the set.');
  }
  const source = replacement === undefined ? images : sourceFromSetImages(replacement);
  let core = input.core;
  let freeLayers = (): void => undefined;
  if (replacement !== undefined) {
    const maxSidePx = Math.min(renderer.capabilities.maxTextureSize, Math.max(sizePx, input.core.colorSizePx));
    const atlas = await uploadCoreAtlas(source, cameras.slice(0, 6), atlases, ledger, maxSidePx, hooks.signal, undefined, CORE_ATLAS_NAME);
    if (!atlas.ok) return atlas;
    core = { ...input.core, coreAtlas: atlas.value, colorSizePx: atlas.value.image.width };
    freeLayers = () => {
      atlas.value.dispose();
      ledger.untrack(CORE_ATLAS_NAME);
    };
  }
  const closeUps = cameras.slice(6);
  if (closeUps.length === 0 || (replacement === undefined && sizePx <= AUX_BASE_SIZE_PX)) {
    return { ok: true, value: { core, auxBase: input.residentAuxBase, dispose: freeLayers } };
  }
  let kept = false;
  try {
    const auxSizePx = Math.min(Math.max(sizePx, AUX_BASE_SIZE_PX), MAX_BAKE_AUX_SIZE_PX);
    const built = await accumulateAuxBase(renderer, geometry, core, closeUps, atlases, source, ledger, { sizePx: auxSizePx, ledgerName: 'aux base (transient)' }, hooks);
    if (!built.ok) return built;
    kept = true;
    return {
      ok: true,
      value: {
        core,
        auxBase: built.value.target.texture,
        dispose() {
          built.value.dispose();
          freeLayers();
        },
      },
    };
  } finally {
    if (!kept) freeLayers();
  }
}

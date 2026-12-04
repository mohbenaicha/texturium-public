import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import { engineFailure, type Result } from '../errors';
import { readReturnedScale, readTileSquarePx } from './cameraTile';
import { computeTileDestination } from './computeTileDestination';
import type { ImageSource } from './imageSource';
import { placeSnappedTile, snapTileToPalette, type PaletteColours } from './paletteSnap';
import { readNativeTile } from './readNativeTile';
import { readTileBottomUp } from './readTileBottomUp';
import { releaseDataAfterUpload } from './releaseDataAfterUpload';

const CORE_LAYER_COUNT = 6;

// The side of each colour layer: the largest tile side among the cameras that have an image. A tile's side is its stored square
// side, times how many times larger its returned image is than its canvas (never less than 1: a smaller image is upscaled, not
// shrunk), so no tile is reduced (R49) and a larger returned image gives more detail (custom R24). Limited by the GPU.
function computeLayerSidePx(core: CameraRecord[], atlases: AtlasRecord[], source: ImageSource, maxSidePx: number): number {
  const sides = core.map((camera) => (camera.imageIndex === null ? 0 : readTileSquarePx(camera, atlases) * Math.max(1, readReturnedScale(camera, atlases, source.sizes))));
  return Math.max(1, Math.min(maxSidePx, Math.round(Math.max(...sides))));
}

// R49, custom R21, R22, R24: each core tile is cropped by its crop rect from the image its camera names and drawn (bilinear) at
// its trim offset into its own L x L layer, so the layers are equal in size and the camera's uv covers the whole layer; the part
// outside the trim shows the snapshot background. Images are opened one at a time, in order, and closed after their tiles are
// read; an image holding no core camera is not opened. The layer of a camera with no image stays zero (transparent) and is never
// read. Rows are stored bottom-up, like a GL texture.
export async function uploadCoreAtlas(
  source: ImageSource,
  cameras: CameraRecord[],
  atlases: AtlasRecord[],
  ledger: AllocationLedger,
  maxSidePx = Number.POSITIVE_INFINITY,
  signal?: AbortSignal,
  palette?: ReadonlyArray<PaletteColours>, // given for a mask set (policy upload 'palette-snap', mask-mode R10); absent: the smooth path
  ledgerName = 'core atlas', // a second atlas beside the resident one takes its own name
):Promise<Result<DataArrayTexture>> {
  const core = cameras.slice(0, CORE_LAYER_COUNT);
  const sizePx = computeLayerSidePx(core, atlases, source, maxSidePx);
  const snap = palette !== undefined;
  const spec = { width: sizePx, height: sizePx, layers: CORE_LAYER_COUNT, format: 'RGBA8', mips: !snap } as const;
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  const layerBytes = sizePx * sizePx * 4;
  const data = new Uint8Array(CORE_LAYER_COUNT * layerBytes);

  const imageIndexes = [...new Set(core.map((camera) => camera.imageIndex).filter((index): index is number => index !== null))].sort((a, b) => a - b);
  for (const imageIndex of imageIndexes) {
    if (signal?.aborted) return engineFailure('aborted', 'The upload of the returned images was cancelled.');
    const opened = await source.open(imageIndex);
    if (!opened.ok) return opened;
    try {
      if (signal?.aborted) return engineFailure('aborted', 'The upload of the returned images was cancelled.');
      core.forEach((camera, layer) => {
        if (camera.imageIndex !== imageIndex) return;
        const squarePx = readTileSquarePx(camera, atlases);
        if (palette) {
          const tile = readNativeTile(opened.value.bitmap, camera.cropRect);
          placeSnappedTile(snapTileToPalette(tile, palette), computeTileDestination(camera.trimRect, squarePx, sizePx), sizePx, data, layer * layerBytes);
          return;
        }
        readTileBottomUp(context, opened.value.bitmap, camera.cropRect, computeTileDestination(camera.trimRect, squarePx, sizePx), sizePx, data, layer * layerBytes);
      });
    } finally {
      opened.value.release();
    }
  }

  const texture = new DataArrayTexture(data, sizePx, sizePx, CORE_LAYER_COUNT);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = !snap;
  texture.minFilter = snap ? NearestFilter : LinearMipmapLinearFilter; // a mask tile is never filtered: a texel shows one palette colour or nothing
  texture.magFilter = snap ? NearestFilter : LinearFilter;
  releaseDataAfterUpload(texture);
  texture.needsUpdate = true;
  ledger.track(ledgerName, spec);
  return { ok: true, value: texture };
}

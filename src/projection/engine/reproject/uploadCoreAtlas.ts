import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import { computeTileDestination } from './computeTileDestination';
import { openReturnedImage, type ReturnedImage } from './openReturnedImage';
import { readTileBottomUp } from './readTileBottomUp';
import { releaseDataAfterUpload } from './releaseDataAfterUpload';
import { computeColorSizePx } from './reprojectParams';

const CORE_LAYER_COUNT = 6;

// R49 and architecture: each core tile is cropped by its crop rect and drawn (bilinear) at its trim offset into its own L x L
// layer, L = the largest core square side, so the layers are equal in size and the camera's uv covers the whole layer; the part
// outside the trim stays transparent. Rows are stored bottom-up, like a GL texture.
export async function uploadCoreAtlas(
  image: ReturnedImage,
  cameras: CameraRecord[],
  atlas: AtlasRecord,
  ledger: AllocationLedger,
): Promise<Result<DataArrayTexture>> {
  const sizePx = computeColorSizePx(atlas.squarePx);
  const spec = { width: sizePx, height: sizePx, layers: CORE_LAYER_COUNT, format: 'RGBA8', mips: true } as const;
  const opened = await openReturnedImage(image);
  if (!opened.ok) return opened;
  const { bitmap } = opened.value;
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  const layerBytes = sizePx * sizePx * 4;
  const data = new Uint8Array(CORE_LAYER_COUNT * layerBytes);
  try {
    for (let layer = 0; layer < CORE_LAYER_COUNT; layer += 1) {
      const camera = cameras[layer]!;
      readTileBottomUp(context, bitmap, camera.cropRect, computeTileDestination(camera.trimRect, atlas.squarePx[layer]!, sizePx), sizePx, data, layer * layerBytes);
    }
  } finally {
    opened.value.release();
  }

  const texture = new DataArrayTexture(data, sizePx, sizePx, CORE_LAYER_COUNT);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  releaseDataAfterUpload(texture);
  texture.needsUpdate = true;
  ledger.track('core atlas', spec);
  return { ok: true, value: texture };
}

import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import { openReturnedImage, type ReturnedImage } from './openReturnedImage';
import { readTileBottomUp } from './readTileBottomUp';
import { releaseDataAfterUpload } from './releaseDataAfterUpload';

const CORE_LAYER_COUNT = 6;

// R49 and architecture: each core tile is cropped by its crop rect and resampled (bilinear) into its own sizePx x sizePx
// layer, so the layers are equal in size although the atlas tiles are not. Rows are stored bottom-up, like a GL texture.
export async function uploadCoreAtlas(
  image: ReturnedImage,
  cameras: CameraRecord[],
  sizePx: number,
  ledger: AllocationLedger,
): Promise<Result<DataArrayTexture>> {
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
      readTileBottomUp(context, bitmap, cameras[layer]!.cropRect, sizePx, data, layer * layerBytes);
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
  ledger.track('core atlas', { width: sizePx, height: sizePx, layers: CORE_LAYER_COUNT, format: 'RGBA8', mips: true });
  return { ok: true, value: texture };
}

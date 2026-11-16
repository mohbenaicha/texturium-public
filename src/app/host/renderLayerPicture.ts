import type { CameraRecord } from '../../projection/engine';

const SNAPSHOT_GREY = '#303030'; // the grey the engine's snapshots are drawn on (engine capture: SNAPSHOT_BACKGROUND)
export const LAYER_PICTURE_PX = 192;

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Mode R4: the card picture is the layer's whole square view. The camera's snapshot is the `crop` rectangle of the returned image and sits
// at the `trim` rectangle of that square, so the card lines up with the weight picture of engine R54.
export function computeLayerPictureRects(crop: CameraRecord['cropRect'], trim: CameraRecord['trimRect'], image: { width: number; height: number }, sizePx: number): { source: PixelRect; destination: PixelRect } {
  return {
    source: { x: crop.x * image.width, y: crop.y * image.height, w: crop.w * image.width, h: crop.h * image.height },
    destination: { x: trim.x * sizePx, y: trim.y * sizePx, w: trim.w * sizePx, h: trim.h * sizePx },
  };
}

// Mode R4: draws one camera's picture on the snapshot grey and returns it as a PNG.
export async function renderLayerPicture(bitmap: ImageBitmap, camera: Pick<CameraRecord, 'cropRect' | 'trimRect'>, sizePx: number = LAYER_PICTURE_PX): Promise<Blob> {
  const { source, destination } = computeLayerPictureRects(camera.cropRect, camera.trimRect, bitmap, sizePx);
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  const context = canvas.getContext('2d')!;
  context.fillStyle = SNAPSHOT_GREY;
  context.fillRect(0, 0, sizePx, sizePx);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, source.x, source.y, source.w, source.h, destination.x, destination.y, destination.w, destination.h);
  return canvas.convertToBlob({ type: 'image/png' });
}

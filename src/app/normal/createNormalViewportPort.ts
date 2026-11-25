import type { PixelPicture } from '../../generation/normal/uprightTypes';
import type { Viewport } from '../../viewport';

export interface NormalViewportPortDeps {
  viewport: Pick<Viewport, 'replacePictureBitmap'>;
  makeBitmap(pixels: PixelPicture): Promise<ImageBitmap>; // the pixels as they are: no colour conversion (R20)
  readStoredBitmap(pictureId: string): Promise<ImageBitmap | null>; // the picture's stored file, decoded without colour conversion; null when it cannot be read
}

/**
 * normal-reauthor R12, R14, R20: what the panel session asks of the viewport. Pixels are turned into a bitmap off the render path; of two requests for one picture the later one wins,
 * and a bitmap that ends up unused is closed here.
 */
export function createNormalViewportPort(deps: NormalViewportPortDeps): { showNormalPixels(pictureId: string, pixels: PixelPicture): void; resyncNormalPicture(pictureId: string): void } {
  const latest = new Map<string, number>();
  const nextRequest = (pictureId: string): number => {
    const mine = (latest.get(pictureId) ?? 0) + 1;
    latest.set(pictureId, mine);
    return mine;
  };

  const present = (pictureId: string, mine: number, made: Promise<ImageBitmap | null>): void => {
    void made
      .then((bitmap) => {
        if (bitmap === null) return;
        if (latest.get(pictureId) !== mine || !deps.viewport.replacePictureBitmap(pictureId, bitmap)) bitmap.close();
      })
      .catch(() => undefined); // the viewport keeps what it shows
  };

  return {
    showNormalPixels: (pictureId, pixels) => present(pictureId, nextRequest(pictureId), deps.makeBitmap(pixels)),
    resyncNormalPicture: (pictureId) => present(pictureId, nextRequest(pictureId), deps.readStoredBitmap(pictureId)),
  };
}

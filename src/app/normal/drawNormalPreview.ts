import type { PixelPicture } from '../../generation/normal/uprightTypes';

/** normal-reauthor R3: draws a normal map scaled into the preview canvas, or clears the canvas when there is none. A browser without a 2D canvas shows nothing. */
export function drawNormalPreview(canvas: HTMLCanvasElement, picture: PixelPicture | null): void {
  const target = canvas.getContext('2d');
  if (target === null) return;
  target.clearRect(0, 0, canvas.width, canvas.height);
  if (picture === null) return;
  const full = document.createElement('canvas');
  full.width = picture.side;
  full.height = picture.side;
  const source = full.getContext('2d');
  if (source === null) return;
  source.putImageData(new ImageData(picture.rgba as Uint8ClampedArray<ArrayBuffer>, picture.side, picture.side), 0, 0);
  target.imageSmoothingQuality = 'high';
  target.drawImage(full, 0, 0, canvas.width, canvas.height);
}

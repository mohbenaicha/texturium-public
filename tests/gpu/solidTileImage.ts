import type { CameraRecord } from '../../src/projection/engine/index';

// A stand-in for the image model's output: each camera's crop rect filled with one solid colour (0-255 per channel).
export async function createSolidTileImage(atlasPx: number, cameras: CameraRecord[], colours: number[][]): Promise<Blob> {
  const canvas = new OffscreenCanvas(atlasPx, atlasPx);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#303030';
  context.fillRect(0, 0, atlasPx, atlasPx);
  cameras.forEach((camera, i) => {
    const colour = colours[i] ?? [128, 128, 128];
    context.fillStyle = `rgb(${colour[0]}, ${colour[1]}, ${colour[2]})`;
    const { x, y, w, h } = camera.cropRect;
    context.fillRect(Math.round(x * atlasPx), Math.round(y * atlasPx), Math.round(w * atlasPx), Math.round(h * atlasPx));
  });
  return canvas.convertToBlob({ type: 'image/png' });
}

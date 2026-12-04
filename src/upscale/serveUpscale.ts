import { UPSCALE_FACTOR } from './tileUpscale';
import { upscaleImage, type TileModel } from './upscaleImage';
import type { UpscaleReply, UpscaleRequest } from './upscaleProtocol';

/** What the worker file talks to: the global scope of the worker. */
export interface UpscaleWorkerScope {
  onmessage: ((event: { data: UpscaleRequest }) => void | Promise<void>) | null;
  postMessage(reply: UpscaleReply): void;
}

interface UpscaleWorkDeps {
  openModel(): Promise<TileModel>;
  createCanvas?: (width: number, height: number) => OffscreenCanvas;
}

/** Upscale R6, R7, R9: answers each image with a PNG twice its size, opening the model once; any failure is answered with its message. */
export function serveUpscale(scope: UpscaleWorkerScope, { openModel, createCanvas = (width, height) => new OffscreenCanvas(width, height) }: UpscaleWorkDeps): void {
  let model: Promise<TileModel> | null = null;

  const upscaleOne = async ({ index, bitmap }: UpscaleRequest): Promise<UpscaleReply> => {
    let source: { data: Uint8ClampedArray; width: number; height: number };
    try {
      const { width, height } = bitmap;
      const reading = createCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      reading.drawImage(bitmap, 0, 0);
      source = { data: reading.getImageData(0, 0, width, height).data, width, height };
    } finally {
      bitmap.close();
    }
    model ??= openModel();
    const width = source.width * UPSCALE_FACTOR;
    const height = source.height * UPSCALE_FACTOR;
    const canvas = createCanvas(width, height);
    const writing = canvas.getContext('2d')!;
    await upscaleImage(
      source,
      await model,
      (rgba, left, top, tileWidth, tileHeight) => writing.putImageData(new ImageData(rgba, tileWidth, tileHeight), left, top),
      (fraction) => scope.postMessage({ type: 'progress', index, fraction }),
    );
    return { type: 'done', index, blob: await canvas.convertToBlob({ type: 'image/png' }), width, height };
  };

  scope.onmessage = async ({ data }) => {
    try {
      scope.postMessage(await upscaleOne(data));
    } catch (error) {
      scope.postMessage({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };
}

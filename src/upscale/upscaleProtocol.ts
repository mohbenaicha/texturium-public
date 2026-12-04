/** One image for the upscale worker; the bitmap is handed over and the worker closes it. */
export interface UpscaleRequest {
  type: 'image';
  index: number;
  bitmap: ImageBitmap;
}

export type UpscaleReply =
  | { type: 'progress'; index: number; fraction: number }
  | { type: 'done'; index: number; blob: Blob; width: number; height: number }
  | { type: 'failed'; message: string };

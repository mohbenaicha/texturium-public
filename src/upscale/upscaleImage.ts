import { TILE_PX, UPSCALE_FACTOR, fillTileInput, listTiles, readTileCore } from './tileUpscale';

/** One run of the model: 3 x 256 x 256 in, 3 x 512 x 512 out, both planar. */
export type TileModel = (input: Float32Array) => Promise<Float32Array>;

/** Takes the finished pixels of one tile, placed in the upscaled image. */
export type TileSink = (rgba: Uint8ClampedArray<ArrayBuffer>, left: number, top: number, width: number, height: number) => void;

/** Upscale R6: the whole image through the model, tile by tile; only one tile's tensors exist at a time. */
export async function upscaleImage(
  source: { data: Uint8ClampedArray; width: number; height: number },
  runModel: TileModel,
  put: TileSink,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const input = new Float32Array(3 * TILE_PX * TILE_PX);
  const expected = input.length * UPSCALE_FACTOR * UPSCALE_FACTOR;
  const tiles = listTiles(source.width, source.height);
  for (const [index, rect] of tiles.entries()) {
    fillTileInput(source.data, source.width, source.height, rect, input);
    const output = await runModel(input);
    if (output.length !== expected) throw new Error('The upscaling model returned a tile of the wrong size.');
    put(readTileCore(output, rect), rect.left * UPSCALE_FACTOR, rect.top * UPSCALE_FACTOR, rect.width * UPSCALE_FACTOR, rect.height * UPSCALE_FACTOR);
    onProgress?.((index + 1) / tiles.length);
  }
}

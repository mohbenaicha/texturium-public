import { describe, expect, it, vi } from 'vitest';
import { upscaleImage } from '../../src/upscale/upscaleImage';
import { TILE_PX } from '../../src/upscale/tileUpscale';

// A 2x nearest-neighbour stand-in for the model.
const nearest = async (input: Float32Array): Promise<Float32Array> => {
  const side = TILE_PX * 2;
  const output = new Float32Array(3 * side * side);
  for (let c = 0; c < 3; c += 1) for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) output[c * side * side + y * side + x] = input[c * TILE_PX * TILE_PX + (y >> 1) * TILE_PX + (x >> 1)]!;
  return output;
};

describe('upscaleImage (upscale R6)', () => {
  it('TestR6_the_result_is_twice_the_size_across_tile_borders', async () => {
    const width = 300;
    const height = 2;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) data.set([i % 256, 0, 0, 255], i * 4);
    const out = new Uint8ClampedArray(width * 2 * height * 2 * 4);
    const progress = vi.fn();
    await upscaleImage({ data, width, height }, nearest, (rgba, left, top, w, h) => {
      for (let y = 0; y < h; y += 1) out.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), ((top + y) * width * 2 + left) * 4);
    }, progress);
    for (const x of [0, 1, 447, 448, 599]) expect(out[(3 * width * 2 + x) * 4]).toBe(data[(width + (x >> 1)) * 4]);
    expect(progress.mock.calls.map((call) => call[0])).toEqual([0.5, 1]);
  });

  it('TestR9_an_output_of_the_wrong_size_is_an_error', async () => {
    await expect(upscaleImage({ data: new Uint8ClampedArray(4), width: 1, height: 1 }, async () => new Float32Array(3), () => undefined)).rejects.toThrow(/model/);
  });
});

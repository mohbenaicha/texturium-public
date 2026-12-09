import { describe, expect, it } from 'vitest';
import { CORE_PX, PAD_PX, TILE_PX, fillTileInput, listTiles, readTileCore } from '../../src/upscale/tileUpscale';

describe('tile arithmetic (upscale R6)', () => {
  it('TestR6_the_tiles_are_256_with_16_discarded_on_each_side', () => {
    expect([TILE_PX, PAD_PX, CORE_PX]).toEqual([256, 16, 224]);
  });

  it('TestR6_the_cores_cover_every_pixel_once', () => {
    for (const [width, height] of [[1, 1], [224, 224], [225, 500], [768, 1328]] as const) {
      const seen = new Uint8Array(width * height);
      for (const tile of listTiles(width, height)) {
        for (let y = tile.top; y < tile.top + tile.height; y += 1) for (let x = tile.left; x < tile.left + tile.width; x += 1) seen[y * width + x]! += 1;
      }
      expect(seen.every((count) => count === 1), `${width}x${height}`).toBe(true);
    }
  });

  it('TestR6_beyond_the_border_the_edge_pixels_repeat', () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]); // 2 x 1: red, green
    const input = new Float32Array(3 * TILE_PX * TILE_PX);
    fillTileInput(pixels, 2, 1, { left: 0, top: 0, width: 2, height: 1 }, input);
    const at = (channel: number, x: number, y: number): number => input[channel * TILE_PX * TILE_PX + y * TILE_PX + x]!;
    expect([at(0, 0, 0), at(1, 0, 0)]).toEqual([1, 0]); // left of and above the image: red
    expect([at(0, PAD_PX, PAD_PX), at(1, PAD_PX + 1, PAD_PX)]).toEqual([1, 1]);
    expect([at(0, 255, 255), at(1, 255, 255)]).toEqual([0, 1]); // right of and below: green
  });

  it('TestR6_only_the_core_of_the_model_output_is_kept_and_it_is_opaque', () => {
    const side = TILE_PX * 2;
    const output = new Float32Array(3 * side * side);
    const first = PAD_PX * 2;
    output[first * side + first] = 1; // red of the first core pixel
    output[2 * side * side + first * side + first + 1] = 2; // blue, out of range: clamped
    const rgba = readTileCore(output, { left: 0, top: 0, width: 3, height: 2 });
    expect(rgba.length).toBe(6 * 4 * 4);
    expect(Array.from(rgba.subarray(0, 8))).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  });
});

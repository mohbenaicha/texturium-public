import { describe, expect, it } from 'vitest';
import { readSilhouetteBounds } from '../../../../src/projection/engine/rig/readSilhouetteBounds';

const SIZE = 8;

function renderWithBlock(x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) pixels[(y * SIZE + x) * 4 + 3] = 255;
  return pixels;
}

describe('readSilhouetteBounds', () => {
  it('TestR4_bounds_are_the_first_and_last_pixel_with_alpha_in_each_direction', () => {
    expect(readSilhouetteBounds(renderWithBlock(2, 1, 5, 6), SIZE)).toEqual({ minX: 2, minY: 1, maxX: 5, maxY: 6 });
  });

  it('TestR4_a_single_pixel_gives_equal_minimum_and_maximum', () => {
    expect(readSilhouetteBounds(renderWithBlock(3, 4, 3, 4), SIZE)).toEqual({ minX: 3, minY: 4, maxX: 3, maxY: 4 });
  });

  it('TestR4_an_empty_render_gives_null', () => {
    expect(readSilhouetteBounds(new Uint8Array(SIZE * SIZE * 4), SIZE)).toBeNull();
  });

  it('TestR4_colour_without_alpha_is_background', () => {
    const pixels = new Uint8Array(SIZE * SIZE * 4).fill(200);
    for (let i = 0; i < SIZE * SIZE; i += 1) pixels[i * 4 + 3] = 0;
    expect(readSilhouetteBounds(pixels, SIZE)).toBeNull();
  });
});

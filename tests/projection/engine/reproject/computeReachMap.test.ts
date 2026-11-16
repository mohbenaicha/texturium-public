import { describe, expect, it } from 'vitest';
import { computeReachMap } from '../../../../src/projection/engine/reproject/computeReachMap';

const BACKGROUND = 1;
const SIZE = 64;

// A flat surface at depth 0.5 with `backgroundColumns` columns of background on the left.
function flatDepth(backgroundColumns: number): Float32Array {
  const depth = new Float32Array(SIZE * SIZE).fill(0.5);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < backgroundColumns; x += 1) depth[y * SIZE + x] = BACKGROUND;
  return depth;
}

describe('computeReachMap', () => {
  it('R15 background pixels are not dropped: their reach is 1, never 0', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    for (let x = 0; x < 10; x += 1) expect(reach[32 * SIZE + x]).toBe(1);
  });

  it('R15 a depth edge drops nothing: with no background in the map every pixel holds the cap', () => {
    const depth = new Float32Array(SIZE * SIZE).fill(0.2);
    for (let y = 0; y < SIZE; y += 1) for (let x = 32; x < SIZE; x += 1) depth[y * SIZE + x] = 0.5;
    const reach = computeReachMap(depth, SIZE);
    for (const x of [30, 31, 32, 33]) expect(reach[32 * SIZE + x]).toBe(255);
  });

  it('R15 a map with no model at all has reach 1 everywhere, never 0', () => {
    expect(Array.from(computeReachMap(new Float32Array(SIZE * SIZE).fill(BACKGROUND), SIZE)).every((v) => v === 1)).toBe(true);
  });

  it('R44 pixels hold the exact distance in pixels to the nearest background pixel', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    // Background columns 0-9 only: no shrink band and no depth-edge pixels.
    expect(reach[32 * SIZE + 10]).toBe(1);
    expect(reach[32 * SIZE + 11]).toBe(2);
    expect(reach[32 * SIZE + 30]).toBe(21);
  });

  it('R44 the stored value is capped at 255 and a map with no background reaches the cap', () => {
    const reach = computeReachMap(new Float32Array(SIZE * SIZE).fill(0.5), SIZE);
    expect(reach[32 * SIZE + 32]).toBe(255);
  });

  it('R44 no pixel is 0', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    expect(Math.min(...Array.from(reach))).toBeGreaterThanOrEqual(1);
  });
});

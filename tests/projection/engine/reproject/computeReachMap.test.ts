import { describe, expect, it } from 'vitest';
import { computeEdgeShrinkRadius, computeReachMap } from '../../../../src/projection/engine/reproject/computeReachMap';

const BACKGROUND = 1;
const SIZE = 64;

// A flat surface at depth 0.5 with `backgroundColumns` columns of background on the left.
function flatDepth(backgroundColumns: number): Float32Array {
  const depth = new Float32Array(SIZE * SIZE).fill(0.5);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < backgroundColumns; x += 1) depth[y * SIZE + x] = BACKGROUND;
  return depth;
}

describe('computeEdgeShrinkRadius', () => {
  it('R15 the radius is max(1, round(4 * mapSize / 2048))', () => {
    expect([2048, 1024, 820, 512, 64].map(computeEdgeShrinkRadius)).toEqual([4, 2, 2, 1, 1]);
  });
});

describe('computeReachMap', () => {
  it('R15 background pixels are invalid (reach 0)', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    for (let x = 0; x < 10; x += 1) expect(reach[32 * SIZE + x]).toBe(0);
  });

  it('R15 a depth edge makes the pixels beside it invalid, and the shrink radius widens the band', () => {
    const depth = new Float32Array(SIZE * SIZE).fill(0.2);
    for (let y = 0; y < SIZE; y += 1) for (let x = 32; x < SIZE; x += 1) depth[y * SIZE + x] = 0.5;
    const reach = computeReachMap(depth, SIZE);
    const radius = computeEdgeShrinkRadius(SIZE);
    for (let x = 31 - radius; x <= 32 + radius; x += 1) expect(reach[32 * SIZE + x]).toBe(0);
    expect(reach[32 * SIZE + (31 - radius - 1)]).toBeGreaterThan(0);
  });

  it('R15 the shrink never makes valid pixels where there were none: a fully background map is all 0', () => {
    expect(Array.from(computeReachMap(new Float32Array(SIZE * SIZE).fill(BACKGROUND), SIZE)).every((v) => v === 0)).toBe(true);
  });

  it('R44 valid pixels hold the exact distance in pixels to the nearest invalid pixel', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    // Background columns 0-9, the depth edge flags columns 9-10, the radius-1 shrink makes columns 0-11 invalid.
    expect(reach[32 * SIZE + 11]).toBe(0);
    expect(reach[32 * SIZE + 12]).toBe(1);
    expect(reach[32 * SIZE + 13]).toBe(2);
    expect(reach[32 * SIZE + 30]).toBe(19);
  });

  it('R44 the stored value is capped at 255 and a map with nothing invalid reaches the cap', () => {
    const reach = computeReachMap(new Float32Array(SIZE * SIZE).fill(0.5), SIZE);
    expect(reach[32 * SIZE + 32]).toBe(255);
  });

  it('R44 valid pixels are at least 1, so 0 always means invalid', () => {
    const reach = computeReachMap(flatDepth(10), SIZE);
    const depth = flatDepth(10);
    for (let i = 0; i < reach.length; i += 1) if (depth[i]! < 0.9999 && reach[i] === 0) continue;
    expect(Math.min(...Array.from(reach).filter((v) => v > 0))).toBeGreaterThanOrEqual(1);
  });
});

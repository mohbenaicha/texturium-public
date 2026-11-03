import { describe, expect, it } from 'vitest';
import { collectIdsInMask, decodeElementId, encodeElementId, pickNearestId, type IdPixels } from '../../../src/meshEdit/model/idPixels';
import { rasterizeShape } from '../../../src/meshEdit/model/shapeMask';

/** Rows are given top to bottom; the buffer stores them bottom to top like a WebGL read-back. */
function pixelsOf(rows: number[][]): IdPixels {
  const height = rows.length;
  const width = rows[0]!.length;
  const data = new Uint8Array(width * height * 4);
  rows.forEach((row, y) =>
    row.forEach((id, x) => {
      const at = ((height - 1 - y) * width + x) * 4;
      data.set([...encodeElementId(id), 255], at);
    }),
  );
  return { width, height, data };
}

describe('R6 R7 element id colours', () => {
  it('R6 an id survives encode and decode up to 2^24 - 1', () => {
    for (const id of [0, 1, 255, 256, 65_535, 65_536, 16_777_215]) expect(decodeElementId(...encodeElementId(id))).toBe(id);
  });
});

describe('R6 picking a click', () => {
  const pixels = pixelsOf([
    [0, 0, 0, 0, 0],
    [0, 0, 7, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 9],
  ]);

  it('R6 the pixel itself wins', () => {
    expect(pickNearestId(pixels, 2, 1)).toBe(7);
  });

  it('R6 a click close to a thin element still finds it, the background far from everything gives 0', () => {
    expect(pickNearestId(pixels, 1, 2, 2)).toBe(7);
    expect(pickNearestId(pixels, 0, 4, 1)).toBe(0);
  });

  it('R6 the nearer of two elements wins', () => {
    expect(pickNearestId(pixels, 3, 3, 2)).toBe(9);
  });

  it('R6 reaching past the edge of the picture is safe', () => {
    expect(pickNearestId(pixels, 0, 0, 1)).toBe(0);
    expect(pickNearestId(pixels, 4, 4, 2)).toBe(9);
  });
});

describe('R7 picking inside a shape', () => {
  const pixels = pixelsOf([
    [1, 1, 2, 2],
    [1, 1, 2, 2],
    [3, 3, 0, 0],
    [3, 3, 0, 0],
  ]);

  it('R7 collects every id with a pixel under the mask and ignores the background', () => {
    const mask = rasterizeShape({ kind: 'box', points: [{ x: 1, y: 0 }, { x: 3, y: 2 }] }, 4, 4);
    expect([...collectIdsInMask(pixels, { x: 0, y: 0 }, mask, 1)].sort()).toEqual([1, 2]);
  });

  it('R7 a lasso leaves out what its outline does not enclose', () => {
    const mask = rasterizeShape({ kind: 'lasso', points: [{ x: 0, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }] }, 4, 4);
    expect([...collectIdsInMask(pixels, { x: 0, y: 0 }, mask, 1)]).toEqual([3]);
  });

  it('R7 device pixels larger than the mask pixels are mapped back', () => {
    const doubled = pixelsOf([
      [1, 1, 2, 2],
      [1, 1, 2, 2],
    ]);
    const mask = rasterizeShape({ kind: 'box', points: [{ x: 1, y: 0 }, { x: 2, y: 1 }] }, 2, 1); // CSS pixel 1 = device pixels 2 and 3
    expect([...collectIdsInMask(doubled, { x: 0, y: 0 }, mask, 2)]).toEqual([2]);
  });
});

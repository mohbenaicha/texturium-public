import { describe, expect, it } from 'vitest';
import { changeSelection } from '../../../src/meshEdit/model/selectionState';
import { rasterizeShape, type ShapeMask } from '../../../src/meshEdit/model/shapeMask';

describe('R6 R7 selection changes', () => {
  it('R6 replace swaps the selection, add and remove edit it, toggle flips one element', () => {
    const start = new Set([1, 2]);
    expect([...changeSelection(start, 'replace', [3])]).toEqual([3]);
    expect([...changeSelection(start, 'add', [2, 3])].sort()).toEqual([1, 2, 3]);
    expect([...changeSelection(start, 'remove', [2, 9])]).toEqual([1]);
    expect([...changeSelection(start, 'toggle', [2, 3])].sort()).toEqual([1, 3]);
  });

  it('R6 never changes the set it is given', () => {
    const start = new Set([1]);
    changeSelection(start, 'add', [2]);
    expect([...start]).toEqual([1]);
  });
});

const covered = (mask: ShapeMask, x: number, y: number): boolean => {
  const column = x - mask.x;
  const row = y - mask.y;
  return column >= 0 && row >= 0 && column < mask.width && row < mask.height && mask.data[row * mask.width + column] === 1;
};

describe('R7 shape masks', () => {
  it('R7 a box covers the pixels between its corners, whichever way it was dragged', () => {
    const mask = rasterizeShape({ kind: 'box', points: [{ x: 30, y: 20 }, { x: 10, y: 10 }] }, 100, 100);
    expect(covered(mask, 10, 10)).toBe(true);
    expect(covered(mask, 29, 19)).toBe(true);
    expect(covered(mask, 30, 20)).toBe(false);
    expect(covered(mask, 9, 10)).toBe(false);
  });

  it('R7 a box is cut off at the viewport edges', () => {
    const mask = rasterizeShape({ kind: 'box', points: [{ x: -20, y: -20 }, { x: 500, y: 40 }] }, 100, 80);
    expect(mask).toMatchObject({ x: 0, y: 0, width: 100, height: 40 });
  });

  it('R7 a lasso covers the inside of its outline', () => {
    const mask = rasterizeShape({ kind: 'lasso', points: [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 10, y: 50 }] }, 100, 100);
    expect(covered(mask, 15, 15)).toBe(true);
    expect(covered(mask, 45, 45)).toBe(false);
  });

  it('R7 a concave lasso leaves its notch out', () => {
    const points = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 20, y: 30 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 30 }, { x: 0, y: 30 }];
    const mask = rasterizeShape({ kind: 'lasso', points }, 100, 100);
    expect(covered(mask, 5, 20)).toBe(true);
    expect(covered(mask, 15, 20)).toBe(false);
    expect(covered(mask, 15, 5)).toBe(true);
  });

  it('R7 a crossing lasso uses the even-odd rule: the loop made by the crossing is not filled twice', () => {
    const bowtie = [{ x: 0, y: 0 }, { x: 40, y: 40 }, { x: 40, y: 0 }, { x: 0, y: 40 }];
    const mask = rasterizeShape({ kind: 'lasso', points: bowtie }, 100, 100);
    expect(covered(mask, 35, 20)).toBe(true);
    expect(covered(mask, 5, 20)).toBe(true);
    expect(covered(mask, 20, 5)).toBe(false);
  });

  it('R7 a lasso with fewer than three points covers nothing', () => {
    const mask = rasterizeShape({ kind: 'lasso', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] }, 100, 100);
    expect(mask.data.some((v) => v === 1)).toBe(false);
  });
});

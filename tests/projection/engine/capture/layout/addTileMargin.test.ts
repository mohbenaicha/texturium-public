import { describe, expect, it } from 'vitest';
import { addTileMargin } from '../../../../../src/projection/engine/capture/layout/addTileMargin';

describe('addTileMargin (snapshot-orientation)', () => {
  it('R5 grows a silhouette box by 1 % of the square on every side', () => {
    const grown = addTileMargin({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
    expect(grown.x).toBeCloseTo(0.24, 2);
    expect(grown.w).toBeCloseTo(0.52, 2);
  });

  it('R5 clamps to the square', () => {
    expect(addTileMargin({ x: 0, y: 0, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

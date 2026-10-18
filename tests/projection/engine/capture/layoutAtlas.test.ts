import { describe, expect, it } from 'vitest';
import type { TilePlacement } from '../../../../src/projection/engine/capture/captureTypes';
import { layoutAtlas } from '../../../../src/projection/engine/capture/layoutAtlas';

function layout(atlasPx: number, auxCount: number): TilePlacement[] {
  const result = layoutAtlas(atlasPx, auxCount);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.tiles;
}

const overlaps = (a: TilePlacement, b: TilePlacement): boolean =>
  a.tile.x < b.tile.x + b.tile.size &&
  b.tile.x < a.tile.x + a.tile.size &&
  a.tile.y < b.tile.y + b.tile.size &&
  b.tile.y < a.tile.y + a.tile.size;

describe('layoutAtlas', () => {
  it('R49 core tile sides follow the specified shares of the atlas side, in layer order', () => {
    const tiles = layout(2048, 0);
    const shares = [0.54, 0.32, 0.43, 0.32, 0.22, 0.22]; // Front, Right, Back, Left, Top, Bottom
    shares.forEach((share, layer) => expect(Math.abs(tiles[layer]!.tile.size - share * 2048)).toBeLessThanOrEqual(1));
  });

  it('R49 Front is top-left with Back to its right, sides below Front, Top above Bottom in one column', () => {
    const [front, right, back, left, top, bottom] = layout(2048, 0) as [TilePlacement, TilePlacement, TilePlacement, TilePlacement, TilePlacement, TilePlacement];
    expect([front.tile.x, front.tile.y]).toEqual([0, 0]);
    expect(back.tile.y).toBe(0);
    expect(back.tile.x).toBeGreaterThanOrEqual(front.tile.x + front.tile.size - 1);
    expect(left.tile.y).toBeGreaterThanOrEqual(front.tile.y + front.tile.size - 1);
    expect(right.tile.y).toBe(left.tile.y);
    expect(right.tile.x).toBeGreaterThanOrEqual(left.tile.x + left.tile.size - 1);
    expect(top.tile.x).toBe(bottom.tile.x);
    expect(bottom.tile.y).toBeGreaterThanOrEqual(top.tile.y + top.tile.size - 1);
    expect(top.tile.x).toBeGreaterThanOrEqual(right.tile.x + right.tile.size - 1);
  });

  it('R49 the crop rect is the tile shrunk by atlasPx/512 pixels on every side', () => {
    for (const [atlasPx, gap] of [[1024, 2], [2048, 4], [4096, 8]] as const) {
      for (const placement of layout(atlasPx, 3)) {
        expect(placement.content.x).toBe(placement.tile.x + gap);
        expect(placement.content.y).toBe(placement.tile.y + gap);
        expect(placement.content.size).toBe(placement.tile.size - 2 * gap);
      }
    }
  });

  it('R9 crop rects are normalised from the top-left, stay inside [0,1] and are square in pixels', () => {
    for (const placement of layout(2048, 12)) {
      const { x, y, w, h } = placement.cropRect;
      expect(x).toBeCloseTo(placement.content.x / 2048, 9);
      expect(y).toBeCloseTo(placement.content.y / 2048, 9);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(1);
      expect(y + h).toBeLessThanOrEqual(1);
      expect(w).toBeCloseTo(h, 9);
    }
  });

  it('R9 tiles never overlap and core tiles are larger than aux tiles for 0 to 30 aux views', () => {
    for (let auxCount = 0; auxCount <= 30; auxCount += 1) {
      const tiles = layout(2048, auxCount);
      expect(tiles).toHaveLength(6 + auxCount);
      for (let i = 0; i < tiles.length; i += 1) {
        for (let j = i + 1; j < tiles.length; j += 1) expect(overlaps(tiles[i]!, tiles[j]!)).toBe(false);
      }
      const smallestCore = Math.min(...tiles.slice(0, 6).map((t) => t.tile.size));
      for (const aux of tiles.slice(6)) expect(aux.tile.size).toBeLessThan(smallestCore);
    }
  });

  it('R49 aux tiles are equal squares, at most 0.14 of the atlas, and at least 0.07 with 30 views', () => {
    for (const auxCount of [1, 7, 8, 13, 30]) {
      const aux = layout(2048, auxCount).slice(6);
      const sizes = new Set(aux.map((t) => t.tile.size));
      expect(sizes.size).toBe(1);
      expect([...sizes][0]!).toBeLessThanOrEqual(0.14 * 2048 + 1);
    }
    expect(layout(2048, 30)[6]!.tile.size).toBeGreaterThanOrEqual(0.07 * 2048 - 1);
  });

  it('R49 few aux views get the largest tile (0.14) and more views shrink the tile', () => {
    const few = layout(2048, 3)[6]!.tile.size;
    const many = layout(2048, 30)[6]!.tile.size;
    expect(Math.abs(few - 0.14 * 2048)).toBeLessThanOrEqual(1);
    expect(many).toBeLessThan(few);
  });

  it('R49 every tile lies inside the atlas', () => {
    for (const placement of layout(1024, 30)) {
      expect(placement.tile.x + placement.tile.size).toBeLessThanOrEqual(1024);
      expect(placement.tile.y + placement.tile.size).toBeLessThanOrEqual(1024);
    }
  });

  it('R49 more aux views than the strips can hold is refused', () => {
    const result = layoutAtlas(2048, 60);
    expect(result.ok).toBe(false);
  });

  it('R49 the aux tile is the largest whole-pixel square that fits all views (218 px for 14 views at 2048)', () => {
    const result = layoutAtlas(2048, 14);
    expect(result.ok && result.value.auxTilePx).toBe(218);
    expect(layout(2048, 14)).toHaveLength(20);
  });

  it('R49 reports the aux tile side in the layout', () => {
    const result = layoutAtlas(2048, 8);
    expect(result.ok && result.value.auxTilePx).toBe(result.ok ? result.value.tiles[6]!.tile.size : -1);
  });
});

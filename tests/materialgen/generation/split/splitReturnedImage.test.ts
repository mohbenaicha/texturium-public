import { describe, expect, it } from 'vitest';
import type { CanvasRule } from '@shared/generation/catalog/canvasRules';
import type { PixelImage } from '@mat/maps';
import { chooseLayout, type PackedLayout } from '@mat/generation/layout/chooseLayout';
import { computeTileCrop, labelImage, splitReturnedImage, type CropRect } from '@mat/generation/split/splitReturnedImage';

const listRule = (canvases: Array<[number, number]>): CanvasRule => ({ kind: 'list', byResolution: { '1K': canvases.map(([width, height]) => ({ width, height })) } });
const layoutOf = (count: number, canvas: [number, number]): PackedLayout => {
  const choice = chooseLayout(listRule([canvas]), '1K', count);
  if (!choice.ok) throw new Error(choice.reason);
  return choice.layout;
};
/** RGB pixels whose red channel is x mod 256 and green is y mod 256, so a crop shows where it came from. */
const coordinates = (width: number, height: number): PixelImage => {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set([x % 256, y % 256, 7], (y * width + x) * 3);
  return { width, height, channels: 3, data };
};

describe('materialgen/generation R47 returned images', () => {
  it('R47 a returned image of any size splits: a 2912 x 1440 answer for a 2:1 canvas gives two tiles', () => {
    const layout = layoutOf(2, [2048, 1024]);
    const outcome = splitReturnedImage('Image 1 (Albedo, Height)', layout, coordinates(2912, 1440));
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.tiles).toHaveLength(2);
  });

  it('R47 a square answer for a 2:1 canvas is not refused for its aspect', () => {
    const layout = layoutOf(2, [1024, 512]);
    expect(splitReturnedImage('Image 2 (Height)', layout, coordinates(1024, 1024)).ok).toBe(true);
  });

  it('R47 a tiny answer splits without a minimum size', () => {
    const layout = layoutOf(2, [600, 300]);
    expect(splitReturnedImage('Image 1 (Albedo, Height)', layout, coordinates(120, 60)).ok).toBe(true);
  });

  it('R47 an image is named by position and maps', () => {
    expect(labelImage(2, ['Height'])).toBe('Image 2 (Height)');
    expect(labelImage(1, ['Albedo', 'Height'])).toBe('Image 1 (Albedo, Height)');
  });
});

describe('materialgen/generation R48 R49 R53 splitting', () => {
  it('R48 a lone map is the whole image, with no inset', () => {
    const layout = layoutOf(1, [512, 512]);
    const outcome = splitReturnedImage('Image 1 (Albedo)', layout, coordinates(512, 512));
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect([outcome.tiles[0]!.width, outcome.tiles[0]!.height]).toEqual([512, 512]);
      expect(outcome.tiles[0]!.data[0]).toBe(0);
    }
  });

  it('R48 each tile is cut exactly to its cell, with no inset', () => {
    const layout = layoutOf(2, [600, 300]);
    expect(computeTileCrop(layout.tiles[0]!, layout, 600, 300)).toEqual({ x: 0, y: 0, width: 300, height: 300 });
    expect(computeTileCrop(layout.tiles[1]!, layout, 600, 300)).toEqual({ x: 300, y: 0, width: 300, height: 300 });
    const stack = layoutOf(2, [256, 512]); // 1x2: cells of 256 x 256
    expect(computeTileCrop(stack.tiles[1]!, stack, 256, 512)).toEqual({ x: 0, y: 256, width: 256, height: 256 });
  });

  it('R48 neighbouring crops touch: no pixel is lost between them', () => {
    const layout = layoutOf(2, [600, 300]);
    const [a, b] = layout.tiles.map((tile) => computeTileCrop(tile, layout, 600, 300)) as [CropRect, CropRect];
    expect(b.x).toBe(a.x + a.width);
    expect(b.x + b.width).toBe(600);
  });

  it('R48 the cut pixels come from the tile, not from the next one', () => {
    const layout = layoutOf(2, [600, 300]);
    const outcome = splitReturnedImage('Image 1', layout, coordinates(600, 300));
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.tiles).toHaveLength(2);
    expect(outcome.tiles[1]!.data[0]).toBe(300 % 256); // red of the first pixel of the second tile: x = 300
    expect(outcome.tiles[1]!.data[1]).toBe(0); // green: y = 0
  });

  it('R49 a returned size one pixel short of the canvas still splits by fractions and reads nothing beyond the image', () => {
    const layout = layoutOf(2, [2000, 1000]);
    const outcome = splitReturnedImage('Image 1', layout, coordinates(1999, 1000));
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.tiles).toHaveLength(2);
    for (let index = 0; index < 2; index += 1) {
      const rect = computeTileCrop(layout.tiles[index]!, layout, 1999, 1000);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(1999);
      expect(rect.y + rect.height).toBeLessThanOrEqual(1000);
    }
  });

  it('R53 a tile that cannot be cut fails the whole image', () => {
    const layout = layoutOf(2, [1024, 512]);
    const crowded: PackedLayout = { ...layout, tiles: [layout.tiles[0]!, { x: 5000, y: 0, width: 100, height: 100 }] };
    const outcome = splitReturnedImage('Image 1', crowded, coordinates(1024, 512));
    expect(outcome.ok).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { coreCamera, CORE_ORDER, paintSheet, putModelPixel } from './markedSheet';

const COLOUR = { top: '#1e64ff', bottom: '#ffd000', front: '#00c853', back: '#ff00c8', left: '#ff2a2a', right: '#00d5ff' };
const BG = '#303030';
// [top edge, bottom edge, left edge, right edge] of each core view, from where the rig's cameras stand.
const EDGES = {
  front: ['top', 'bottom', 'left', 'right'],
  right: ['top', 'bottom', 'front', 'back'],
  back: ['top', 'bottom', 'right', 'left'],
  left: ['top', 'bottom', 'back', 'front'],
  top: ['back', 'front', 'left', 'right'],
  bottom: ['front', 'back', 'left', 'right'],
} as const;

const countColour = (at: (x: number, y: number) => string, colour: string, x0: number, x1: number, y0: number, y1: number) => {
  let count = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (at(x, y) === colour) count += 1;
  return count;
};

describe('paintViewMarks', () => {
  it.each(CORE_ORDER)('R2 the %s view has on each edge the colour of the side that edge faces', (view) => {
    const { at } = paintSheet({ camera: coreCamera(view) });
    const [top, bottom, left, right] = EDGES[view];
    for (let depth = 0; depth < 4; depth += 1) {
      expect(at(60, depth)).toBe(COLOUR[top]);
      expect(at(60, 199 - depth)).toBe(COLOUR[bottom]);
      expect(at(depth, 100)).toBe(COLOUR[left]);
      expect(at(199 - depth, 100)).toBe(COLOUR[right]);
    }
    expect(at(60, 4)).toBe(BG);
    expect(at(0, 0)).toBe(COLOUR[top]);
  });

  it('R2 a strip never covers a model pixel', () => {
    const { at } = paintSheet({ model: (pixels, width) => putModelPixel(pixels, width, 60, 1) });
    expect(at(60, 1)).toBe('#b8b8b8');
    expect(at(61, 1)).toBe(COLOUR.top);
  });

  it('R1 an auxiliary view gets no mark', () => {
    const { at } = paintSheet({ camera: { ...coreCamera('front'), id: 'aux-0', role: 'aux' }, gridStep: 0.5 });
    expect(countColour(at, BG, 0, 200, 0, 200)).toBe(200 * 200);
  });

  it('R3 grid lines lie on whole multiples of the step, major thicker than minor', () => {
    // The view shows u from -1.005 to 0.995: 100 px per unit, the origin inside pixel 100.
    const camera = { ...coreCamera('front'), frustum: { left: -1.005, right: 0.995, bottom: -0.995, top: 1.005, near: 1, far: 5 } };
    const { at } = paintSheet({ camera, gridStep: 0.5 });
    const row = 75; // between horizontal lines
    expect([at(100, row), at(101, row)]).toEqual(['#707070', '#707070']);
    expect([at(99, row), at(102, row)]).toEqual([BG, BG]);
    expect(at(150, row)).toBe('#707070'); // u = 0.5
    expect(at(110, row)).toBe('#4a4a4a'); // u = 0.1
    expect([at(109, row), at(111, row)]).toEqual([BG, BG]);
  });

  it('R3 twice the pixels per world unit gives twice the spacing', () => {
    const majorColumns = (half: number) => {
      const camera = { ...coreCamera('front'), frustum: { left: -half - 0.005, right: half - 0.005, bottom: -half, top: half, near: 1, far: 5 } };
      const { at } = paintSheet({ camera, gridStep: 0.25 });
      const found: number[] = [];
      for (let x = 5; x < 195; x += 1) if (at(x, 33) === '#707070' && at(x - 1, 33) !== '#707070') found.push(x);
      return found;
    };
    const spacing = (columns: number[]) => columns[1]! - columns[0]!;
    expect(spacing(majorColumns(0.5))).toBe(2 * spacing(majorColumns(1)));
  });

  it('R3 minor lines are dropped under 4 px apart, and the model hides lines', () => {
    const camera = { ...coreCamera('front'), frustum: { left: -10.05, right: 9.95, bottom: -9.95, top: 10.05, near: 1, far: 5 } };
    const dense = paintSheet({ camera, gridStep: 1 }); // minor 0.2 units = 2 px
    expect(countColour(dense.at, '#4a4a4a', 4, 196, 4, 196)).toBe(0);
    expect(countColour(dense.at, '#707070', 4, 196, 4, 196)).toBeGreaterThan(0);
    const covered = paintSheet({ camera, gridStep: 1, model: (pixels, width) => putModelPixel(pixels, width, 100, 75) });
    expect(dense.at(100, 75)).toBe('#707070');
    expect(covered.at(100, 75)).toBe('#b8b8b8');
  });

  it('R3 no grid at all where major lines would be under 8 px apart', () => {
    const camera = { ...coreCamera('front'), frustum: { left: -20, right: 20, bottom: -20, top: 20, near: 1, far: 5 } };
    const { at } = paintSheet({ camera, gridStep: 1 }); // 5 px apart
    expect(countColour(at, '#707070', 4, 196, 4, 196)).toBe(0);
  });

  it.each(CORE_ORDER)('R4 the %s view carries a white letter in its top right corner, over the model', (view) => {
    const filled = (pixels: Uint8ClampedArray, width: number) => {
      for (let y = 0; y < 200; y += 1) for (let x = 0; x < 200; x += 1) putModelPixel(pixels, width, x, y);
    };
    const { at } = paintSheet({ camera: coreCamera(view), model: filled });
    expect(countColour(at, '#ffffff', 150, 196, 4, 40)).toBeGreaterThan(20);
    expect(countColour(at, '#ffffff', 0, 150, 0, 200)).toBe(0);
    expect(countColour(at, '#ffffff', 0, 200, 40, 200)).toBe(0);
  });

  it.each([
    [100, 7], // 8 % is 8 px: one times the 7 px letter
    [1000, 56], // 8 % is 80 px: capped at eight times
  ])('R4 in a view %s px wide the letter is %s px tall', (side, height) => {
    const { at } = paintSheet({ side });
    const rows = new Set<number>();
    for (let y = 0; y < Math.min(side, 80); y += 1) for (let x = side - 70; x < side; x += 1) if (at(x, y) === '#ffffff') rows.add(y);
    expect(rows.size).toBe(height);
  });

  it.each([
    [2048, 140, 42], // a thin view: its own 8 % would give 7 px
    [1024, 140, 21],
    [4096, 1000, 84], // the minimum wins over the cap of eight times
    [2048, 40, 21], // 42 px does not fit between the strips: the largest that does
  ])('R4 on a %s px sheet a view %s px high has a letter %s px tall', (canvasSide, viewHeight, height) => {
    const { at } = paintSheet({ side: 1000, viewHeight, canvasSide });
    const rows = new Set<number>();
    for (let y = 0; y < Math.min(viewHeight, 120); y += 1) for (let x = 850; x < 1000; x += 1) if (at(x, y) === '#ffffff') rows.add(y);
    expect(rows.size).toBe(height);
  });

  it('R4 a view too small for the letter gets none', () => {
    const { at } = paintSheet({ side: 12 });
    expect(countColour(at, '#ffffff', 0, 12, 0, 12)).toBe(0);
  });

  it('R5 nothing is drawn outside the view and every pixel ends opaque', () => {
    const { pixels, width } = paintSheet({ gridStep: 0.5 });
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        expect(pixels[offset + 3]).toBe(255);
        if (x < 10 || x >= 210 || y < 10 || y >= 210) expect([pixels[offset], pixels[offset + 1], pixels[offset + 2]]).toEqual([48, 48, 48]);
      }
    }
  });

  it('R9 the same inputs give the same pixels', () => {
    expect(paintSheet({ gridStep: 0.2 }).pixels).toEqual(paintSheet({ gridStep: 0.2 }).pixels);
  });
});

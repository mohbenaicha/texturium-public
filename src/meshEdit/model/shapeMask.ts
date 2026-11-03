export interface ShapePoint {
  x: number;
  y: number;
}

export interface SelectionShape {
  kind: 'box' | 'lasso';
  points: readonly ShapePoint[]; // a box: two opposite corners; a lasso: the outline, closed implicitly
}

/** Which pixels a shape covers, as the rectangle holding them cut to the viewport (R7). */
export interface ShapeMask {
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8Array; // 1 = covered, row by row
}

const EMPTY: ShapeMask = { x: 0, y: 0, width: 0, height: 0, data: new Uint8Array(0) };

function clippedBounds(points: readonly ShapePoint[], viewportWidth: number, viewportHeight: number): Omit<ShapeMask, 'data'> {
  const left = Math.max(0, Math.floor(Math.min(...points.map((p) => p.x))));
  const top = Math.max(0, Math.floor(Math.min(...points.map((p) => p.y))));
  const right = Math.min(viewportWidth, Math.ceil(Math.max(...points.map((p) => p.x))));
  const bottom = Math.min(viewportHeight, Math.ceil(Math.max(...points.map((p) => p.y))));
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** A box covers the pixels between its corners; a lasso covers its inside by the even-odd rule, so a crossing outline leaves its loops unfilled twice. */
export function rasterizeShape(shape: SelectionShape, viewportWidth: number, viewportHeight: number): ShapeMask {
  if (shape.kind === 'lasso' && shape.points.length < 3) return EMPTY;
  if (shape.points.length < 2) return EMPTY;
  const bounds = clippedBounds(shape.points, viewportWidth, viewportHeight);
  if (bounds.width === 0 || bounds.height === 0) return EMPTY;
  const data = new Uint8Array(bounds.width * bounds.height);
  if (shape.kind === 'box') {
    data.fill(1);
    return { ...bounds, data };
  }
  const points = shape.points;
  for (let row = 0; row < bounds.height; row += 1) {
    const y = bounds.y + row + 0.5;
    const crossings: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(bounds.x, Math.ceil(crossings[k]! - 0.5));
      const to = Math.min(bounds.x + bounds.width, Math.ceil(crossings[k + 1]! - 0.5));
      for (let x = from; x < to; x += 1) data[row * bounds.width + (x - bounds.x)] = 1;
    }
  }
  return { ...bounds, data };
}

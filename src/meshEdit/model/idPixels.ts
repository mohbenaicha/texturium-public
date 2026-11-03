import type { ShapeMask } from './shapeMask';

/** Pixels read back from the element id render: RGBA bytes, rows from the bottom (as WebGL returns them). */
export interface IdPixels {
  width: number;
  height: number;
  data: Uint8Array;
}

export const CLICK_REACH_PX = 2;

/** An element id as the RGB bytes of its flat colour; 0 (black) is the background. */
export function encodeElementId(id: number): [number, number, number] {
  return [id & 255, (id >> 8) & 255, (id >> 16) & 255];
}

export function decodeElementId(red: number, green: number, blue: number): number {
  return red | (green << 8) | (blue << 16);
}

function idAt(pixels: IdPixels, x: number, y: number): number {
  const at = ((pixels.height - 1 - y) * pixels.width + x) * 4; // y counts from the top
  return decodeElementId(pixels.data[at]!, pixels.data[at + 1]!, pixels.data[at + 2]!);
}

/** R6: the element under a pixel, or else the nearest one within `reach` pixels (a thin edge is still clickable); 0 = background. */
export function pickNearestId(pixels: IdPixels, x: number, y: number, reach = CLICK_REACH_PX): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
      const id = idAt(pixels, px, py);
      const distance = dx * dx + dy * dy;
      if (id !== 0 && distance < bestDistance) {
        best = id;
        bestDistance = distance;
      }
    }
  }
  return best;
}

/**
 * R7: every id with at least one pixel under the mask. `pixels` covers the rectangle `area` (in device pixels, from the top-left of the viewport);
 * `scale` is device pixels per mask pixel (the mask counts CSS pixels).
 */
export function collectIdsInMask(pixels: IdPixels, area: { x: number; y: number }, mask: ShapeMask, scale: number): Set<number> {
  const ids = new Set<number>();
  for (let row = 0; row < pixels.height; row += 1) {
    const maskY = Math.floor((area.y + row) / scale) - mask.y;
    if (maskY < 0 || maskY >= mask.height) continue;
    for (let column = 0; column < pixels.width; column += 1) {
      const maskX = Math.floor((area.x + column) / scale) - mask.x;
      if (maskX < 0 || maskX >= mask.width || mask.data[maskY * mask.width + maskX] === 0) continue;
      const id = idAt(pixels, column, row);
      if (id !== 0) ids.add(id);
    }
  }
  return ids;
}

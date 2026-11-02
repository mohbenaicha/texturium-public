import { toCanvasSize } from './canvasSize';
import type { CanvasSize, PixelRect } from './layout/layoutTypes';

const BORDER_PX = 1; // the layout gap (R49), so a border fits between neighbouring tiles
const CORNER_RADIUS_PX = 3;

// Signed distance from a point to a rounded rectangle centred on (centreX, centreY): negative inside.
function distanceToRoundedRect(pointX: number, pointY: number, centreX: number, centreY: number, halfW: number, halfH: number): number {
  const beyondX = Math.abs(pointX - centreX) - (halfW - CORNER_RADIUS_PX);
  const beyondY = Math.abs(pointY - centreY) - (halfH - CORNER_RADIUS_PX);
  return Math.hypot(Math.max(beyondX, 0), Math.max(beyondY, 0)) + Math.min(Math.max(beyondX, beyondY), 0) - CORNER_RADIUS_PX;
}

// R10: draws a white border of 1 pixel with rounded outer corners directly outside each tile's content rectangle, on top-down RGBA bytes.
// The content is never touched, the border is clipped to the atlas, and edge pixels are blended by coverage so the corners are smooth.
export function drawTileBorders(pixels: Uint8ClampedArray, canvas: number | CanvasSize, tiles: readonly PixelRect[]): void {
  const { width, height } = toCanvasSize(canvas);
  for (const tile of tiles) {
    const left = tile.x - BORDER_PX;
    const top = tile.y - BORDER_PX;
    const outerW = tile.w + 2 * BORDER_PX;
    const outerH = tile.h + 2 * BORDER_PX;
    const centreX = left + outerW / 2;
    const centreY = top + outerH / 2;
    for (let y = Math.max(0, top); y < Math.min(height, top + outerH); y += 1) {
      for (let x = Math.max(0, left); x < Math.min(width, left + outerW); x += 1) {
        const inContent = x >= tile.x && x < tile.x + tile.w && y >= tile.y && y < tile.y + tile.h;
        if (inContent) continue;
        const coverage = Math.min(1, Math.max(0, 0.5 - distanceToRoundedRect(x + 0.5, y + 0.5, centreX, centreY, outerW / 2, outerH / 2)));
        if (coverage === 0) continue;
        const offset = (y * width + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) pixels[offset + channel] = pixels[offset + channel]! * (1 - coverage) + 255 * coverage;
      }
    }
  }
}

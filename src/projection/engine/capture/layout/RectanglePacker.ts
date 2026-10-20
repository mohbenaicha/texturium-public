import type { PixelRect, PlacementRule, TileSize } from './layoutTypes';

const contains = (outer: PixelRect, inner: PixelRect) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;
const intersects = (a: PixelRect, b: PixelRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Maximal-rectangles packing into one bin (R49). Items are never turned. One instance is one packing attempt: it remembers the
// free rectangles between place() calls.
export class RectanglePacker {
  private free: PixelRect[];

  constructor(width: number, height: number) {
    this.free = [{ x: 0, y: 0, w: width, h: height }];
  }

  // Puts the item into the free slot the rule scores lowest (ties: smaller y, then smaller x) at that slot's top-left corner.
  place(item: TileSize, rule: PlacementRule): PixelRect | null {
    let best: PixelRect | null = null;
    let bestScore = Infinity;
    for (const slot of this.free) {
      if (slot.w < item.w || slot.h < item.h) continue;
      const score = rule.score(slot, item);
      const better = score < bestScore || (score === bestScore && best !== null && (slot.y < best.y || (slot.y === best.y && slot.x < best.x)));
      if (better) {
        best = slot;
        bestScore = score;
      }
    }
    if (!best) return null;
    const placed = { x: best.x, y: best.y, w: item.w, h: item.h };
    this.cutOut(placed);
    return placed;
  }

  // Every free rectangle that touches the placed one is split into the up to four pieces around it; then pieces lying inside
  // another free rectangle are dropped.
  private cutOut(placed: PixelRect): void {
    const next: PixelRect[] = [];
    for (const slot of this.free) {
      if (!intersects(slot, placed)) {
        next.push(slot);
        continue;
      }
      if (placed.x > slot.x) next.push({ x: slot.x, y: slot.y, w: placed.x - slot.x, h: slot.h });
      if (placed.x + placed.w < slot.x + slot.w) next.push({ x: placed.x + placed.w, y: slot.y, w: slot.x + slot.w - placed.x - placed.w, h: slot.h });
      if (placed.y > slot.y) next.push({ x: slot.x, y: slot.y, w: slot.w, h: placed.y - slot.y });
      if (placed.y + placed.h < slot.y + slot.h) next.push({ x: slot.x, y: placed.y + placed.h, w: slot.w, h: slot.y + slot.h - placed.y - placed.h });
    }
    this.free = next.filter((piece, i) => !next.some((other, j) => i !== j && contains(other, piece) && (!contains(piece, other) || j < i)));
  }
}

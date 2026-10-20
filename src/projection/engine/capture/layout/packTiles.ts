import { RectanglePacker } from './RectanglePacker';
import type { LayoutPolicy, PixelRect, TilePacking, TileSize } from './layoutTypes';

const orderCache = new Map<number, number[][]>();

// Every order of 0..count-1, in lexicographic order.
function listOrders(count: number): number[][] {
  const cached = orderCache.get(count);
  if (cached) return cached;
  const orders: number[][] = [];
  const walk = (prefix: number[], rest: number[]) => {
    if (rest.length === 0) orders.push(prefix);
    rest.forEach((value, i) => walk([...prefix, value], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  walk([], Array.from({ length: count }, (_, i) => i));
  orderCache.set(count, orders);
  return orders;
}

const inset = (rect: PixelRect, gapPx: number): PixelRect => ({ x: rect.x + gapPx, y: rect.y + gapPx, w: rect.w - 2 * gapPx, h: rect.h - 2 * gapPx });

// R49: packs the core tiles and then the aux tiles, each grown by the gap, into the atlas. Every order of the cores (lexicographic)
// is tried under every placement rule of the policy (in list order, order-major); the first (order, rule) that places all the
// tiles is the result. Aux tiles are placed tallest first, ties in the order given. Null when none fits. The returned rectangles
// are the tiles themselves (without the gap), the cores in layer order and the aux in the order given.
export function packTiles(coreTiles: readonly TileSize[], auxTiles: readonly TileSize[], gapPx: number, atlasPx: number, policy: LayoutPolicy): TilePacking | null {
  const auxOrder = auxTiles.map((_, i) => i).sort((a, b) => auxTiles[b]!.h - auxTiles[a]!.h || a - b);
  const grown = (tile: TileSize): TileSize => ({ w: tile.w + 2 * gapPx, h: tile.h + 2 * gapPx });
  const orders = listOrders(coreTiles.length);
  for (let orderIndex = 0; orderIndex < orders.length; orderIndex += 1) {
    for (const rule of policy.placementRules) {
      const packer = new RectanglePacker(atlasPx, atlasPx);
      const cores: PixelRect[] = new Array(coreTiles.length);
      let fitted = true;
      for (const layer of orders[orderIndex]!) {
        const slot = packer.place(grown(coreTiles[layer]!), rule);
        if (!slot) {
          fitted = false;
          break;
        }
        cores[layer] = inset(slot, gapPx);
      }
      if (!fitted) continue;
      const aux: PixelRect[] = new Array(auxTiles.length);
      for (const index of auxOrder) {
        const slot = packer.place(grown(auxTiles[index]!), rule);
        if (!slot) {
          fitted = false;
          break;
        }
        aux[index] = inset(slot, gapPx);
      }
      if (fitted) return { cores, aux, orderIndex, ruleName: rule.name };
    }
  }
  return null;
}

import { findIslands } from './findIslands';
import { rasterizeIslandMask, type IslandMask } from './rasterizeIslandMask';
import { BLACK_SUM, EMPTY_ISLAND_SHARE, type PixelPicture, type UvMesh } from './uprightTypes';

export interface LitIsland {
  index: number; // island number, stable for one mesh
  triangles: readonly number[];
  area: IslandMask; // the island's texels in the source albedo, grown by PIECE_PADDING_PX
}

/** normal-map R15: an island is empty when fewer than EMPTY_ISLAND_SHARE of its texels are non-black. */
export function isEmptyIsland(litTexels: number, totalTexels: number): boolean {
  return totalTexels === 0 || litTexels / totalTexels < EMPTY_ISLAND_SHARE;
}

function countLitTexels(source: PixelPicture, area: IslandMask): { lit: number; total: number } {
  let lit = 0;
  let total = 0;
  for (let y = 0; y < area.height; y += 1) {
    for (let x = 0; x < area.width; x += 1) {
      if (area.mask[y * area.width + x] === 0) continue;
      total += 1;
      const sx = area.minX + x;
      const sy = area.minY + y;
      if (sx < 0 || sy < 0 || sx >= source.side || sy >= source.side) continue;
      const o = (sy * source.side + sx) * 4;
      if (source.rgba[o]! + source.rgba[o + 1]! + source.rgba[o + 2]! > BLACK_SUM) lit += 1;
    }
  }
  return { lit, total };
}

/** normal-map R15: the mesh's islands the albedo's bake reached, in island order. */
export function findLitIslands(source: PixelPicture, mesh: UvMesh): LitIsland[] {
  const lit: LitIsland[] = [];
  findIslands(mesh).forEach((triangles, index) => {
    const area = rasterizeIslandMask(mesh, triangles, source.side);
    const counted = countLitTexels(source, area);
    if (!isEmptyIsland(counted.lit, counted.total)) lit.push({ index, triangles, area });
  });
  return lit;
}

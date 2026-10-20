import type { Result } from '../../errors';
import { computeFullScaleFactors, computeSquareSides, computeTileRect, computeWeightSquarePx, snapTrimToGrid } from './computeScaleUp';
import type { AtlasLayout, FractionRect, LayoutPolicy, PixelRect, TilePacking, TilePlacement, TileSize } from './layoutTypes';
import { layoutUntrimmed } from './layoutUntrimmed';
import { packTiles } from './packTiles';
import { searchAuxSide } from './searchAuxSide';
import { searchShrinkShare } from './searchShrinkShare';

const CORE_COUNT = 6;

// The silhouette bounds of every camera, each in fractions of that camera's own fitted square (R4).
export interface LayoutInput {
  atlasPx: number;
  coreSilhouettes: readonly FractionRect[]; // layer order Front, Right, Back, Left, Top, Bottom
  auxSilhouettes: readonly FractionRect[]; // pick order
}

interface Tile {
  trim: FractionRect;
  rect: PixelRect; // the trim on the square's own pixel grid
  squarePx: number;
}

const toTile = (trim: FractionRect, squarePx: number): Tile => ({ trim, rect: computeTileRect(trim, squarePx), squarePx });
const toSize = (tile: Tile): TileSize => ({ w: tile.rect.w, h: tile.rect.h });

function toPlacement(cameraIndex: number, tile: Tile, content: PixelRect, atlasPx: number): TilePlacement {
  const { rect, squarePx } = tile;
  return {
    cameraIndex,
    content,
    cropRect: { x: content.x / atlasPx, y: content.y / atlasPx, w: content.w / atlasPx, h: content.h / atlasPx },
    trimRect: tile.trim,
    window: { x: rect.x / squarePx, y: rect.y / squarePx, w: rect.w / squarePx, h: rect.h / squarePx },
    squarePx,
  };
}

// R4, R9, R49: where every camera's trimmed, scaled snapshot goes in the atlas. The cores are scaled up toward their appointed
// areas, with the least shrink share that lets them pack; the aux tiles then take the largest shared side that fits, giving up
// aux views by the policy's drop rule until they do. When even the full tolerance does not pack the cores, the untrimmed layout.
export function layoutAtlas(input: LayoutInput, policy: LayoutPolicy): Result<AtlasLayout> {
  const { atlasPx, coreSilhouettes, auxSilhouettes } = input;
  if (coreSilhouettes.length !== CORE_COUNT) {
    return { ok: false, error: { code: 'internal', message: `The layout needs ${CORE_COUNT} core silhouettes, got ${coreSilhouettes.length}.` } };
  }
  const gapPx = policy.gapPx(atlasPx);
  const weightSquares = coreSilhouettes.map((_, layer) => computeWeightSquarePx(policy.coreWeights[layer]!, atlasPx));
  const trims = coreSilhouettes.map((silhouette, layer) => snapTrimToGrid(silhouette, weightSquares[layer]!, gapPx, policy.trimGrowthShare));
  const fullFactors = computeFullScaleFactors(trims, atlasPx, policy);
  const coresAt = (shrinkShare: number): Tile[] => computeSquareSides(fullFactors, shrinkShare, atlasPx, policy).map((side, layer) => toTile(trims[layer]!, side));

  const shrinkShare = searchShrinkShare((share) => packTiles(coresAt(share).map(toSize), [], gapPx, atlasPx, policy) !== null, policy.shrinkSearchSteps);
  if (shrinkShare === null) return layoutUntrimmed(atlasPx, auxSilhouettes.length);
  const cores = coresAt(shrinkShare);
  const coreSizes = cores.map(toSize);

  const auxTilesAt = (kept: readonly number[], sidePx: number): Tile[] =>
    kept.map((index) => toTile(snapTrimToGrid(auxSilhouettes[index]!, sidePx, gapPx, policy.trimGrowthShare), sidePx));
  const packAux = (kept: readonly number[], sidePx: number): TilePacking | null => packTiles(coreSizes, auxTilesAt(kept, sidePx).map(toSize), gapPx, atlasPx, policy);

  let kept: readonly number[] = auxSilhouettes.map((_, index) => index);
  const dropped: number[] = [];
  let auxSidePx = 0;
  while (kept.length > 0) {
    const { minShare, maxShare } = policy.auxSideRange;
    const side = searchAuxSide((sidePx) => packAux(kept, sidePx) !== null, Math.floor(minShare * atlasPx), Math.floor(maxShare * atlasPx), policy.auxSearchSteps);
    if (side !== null) {
      auxSidePx = side;
      break;
    }
    const remaining = policy.dropRule(kept);
    if (remaining.length >= kept.length) {
      return { ok: false, error: { code: 'internal', message: 'The auxiliary views do not fit and the drop rule gave none up.' } };
    }
    dropped.push(...kept.filter((index) => !remaining.includes(index)));
    kept = remaining;
  }

  const packing = packTiles(coreSizes, auxTilesAt(kept, auxSidePx).map(toSize), gapPx, atlasPx, policy);
  if (!packing) return { ok: false, error: { code: 'internal', message: 'The chosen layout no longer packs.' } };
  const auxTiles = auxTilesAt(kept, auxSidePx);
  const tiles = [
    ...cores.map((tile, layer) => toPlacement(layer, tile, packing.cores[layer]!, atlasPx)),
    ...kept.map((index, position) => toPlacement(CORE_COUNT + index, auxTiles[position]!, packing.aux[position]!, atlasPx)),
  ];
  return { ok: true, value: { tiles, layout: 'trimmed', shrinkShare, auxSidePx, droppedAuxIndices: dropped } };
}

import type { Result } from '../../errors';
import { computeFullScaleFactors, computeSquareSides, computeTileRect, computeWeightSquarePx, snapTrimToGrid } from './computeScaleUp';
import type { AtlasLayout, FractionRect, LayoutPolicy, PixelRect, TilePacking, TilePlacement, TileSize } from './layoutTypes';
import { fillAuxViews, type FillView } from './fillAuxViews';
import { layoutUntrimmed } from './layoutUntrimmed';
import { packTiles } from './packTiles';
import { searchAuxSide } from './searchAuxSide';
import { searchShrinkShare } from './searchShrinkShare';

const CORE_COUNT = 6;

// The silhouette bounds of every camera, each in fractions of that camera's own fitted square (R4).
export interface LayoutInput {
  atlasPx: number;
  coreSilhouettes: readonly FractionRect[]; // layer order Front, Right, Back, Left, Top, Bottom
  auxSilhouettes: readonly FractionRect[]; // pick order: the required views, then the fill views (R50)
  requiredAuxCount?: number; // how many of auxSilhouettes are required; all of them when absent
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
  const requiredAuxCount = Math.min(input.requiredAuxCount ?? auxSilhouettes.length, auxSilhouettes.length);
  const extraIndices = auxSilhouettes.map((_, index) => index).slice(requiredAuxCount);
  const gapPx = policy.gapPx(atlasPx);
  const weightSquares = coreSilhouettes.map((_, layer) => computeWeightSquarePx(policy.coreWeights[layer]!, atlasPx));
  const trims = coreSilhouettes.map((silhouette, layer) => snapTrimToGrid(silhouette, weightSquares[layer]!, gapPx, policy.trimGrowthShare));
  const fullFactors = computeFullScaleFactors(trims, atlasPx, policy);
  const coresAt = (shrinkShare: number): Tile[] => computeSquareSides(fullFactors, shrinkShare, atlasPx, policy).map((side, layer) => toTile(trims[layer]!, side));

  const shrinkShare = searchShrinkShare((share) => packTiles(coresAt(share).map(toSize), [], gapPx, atlasPx, policy) !== null, policy.shrinkSearchSteps);
  if (shrinkShare === null) {
    const untrimmed = layoutUntrimmed(atlasPx, requiredAuxCount);
    return untrimmed.ok ? { ok: true, value: { ...untrimmed.value, droppedAuxIndices: extraIndices } } : untrimmed; // R50: the fallback holds the required views only
  }
  const cores = coresAt(shrinkShare);
  const coreSizes = cores.map(toSize);

  const auxTileAt = (index: number, sidePx: number): Tile => toTile(snapTrimToGrid(auxSilhouettes[index]!, sidePx, gapPx, policy.trimGrowthShare), sidePx);
  const auxTilesAt = (kept: readonly number[], sidePx: number): Tile[] => kept.map((index) => auxTileAt(index, sidePx));
  const packAux = (kept: readonly number[], sidePx: number): TilePacking | null => packTiles(coreSizes, auxTilesAt(kept, sidePx).map(toSize), gapPx, atlasPx, policy);

  let kept: readonly number[] = auxSilhouettes.slice(0, requiredAuxCount).map((_, index) => index);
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

  // R50: the fill views go into what the required views left, never larger than the shared aux side.
  const requiredTiles = auxTilesAt(kept, auxSidePx);
  const fillTiles = (views: readonly FillView[]): Tile[] => views.map((view) => auxTileAt(view.index, view.sidePx));
  const { minShare, maxShare } = policy.auxSideRange;
  const atlasIsFull = dropped.length > 0; // no room for a view less useful than a dropped required one
  const fill = fillAuxViews(
    atlasIsFull ? [] : extraIndices,
    Math.floor(minShare * atlasPx),
    auxSidePx > 0 ? auxSidePx : Math.floor(maxShare * atlasPx),
    policy.auxSearchSteps,
    (views) => packTiles(coreSizes, [...requiredTiles, ...fillTiles(views)].map(toSize), gapPx, atlasPx, policy) !== null,
  );

  const auxTiles = [...requiredTiles, ...fillTiles(fill.placed)];
  const auxIndices = [...kept, ...fill.placed.map((view) => view.index)];
  const packing = packTiles(coreSizes, auxTiles.map(toSize), gapPx, atlasPx, policy);
  if (!packing) return { ok: false, error: { code: 'internal', message: 'The chosen layout no longer packs.' } };
  const tiles = [
    ...cores.map((tile, layer) => toPlacement(layer, tile, packing.cores[layer]!, atlasPx)),
    ...auxIndices.map((index, position) => toPlacement(CORE_COUNT + index, auxTiles[position]!, packing.aux[position]!, atlasPx)),
  ];
  return { ok: true, value: { tiles, layout: 'trimmed', shrinkShare, auxSidePx, droppedAuxIndices: [...dropped, ...(atlasIsFull ? extraIndices : fill.unplaced)] } };
}

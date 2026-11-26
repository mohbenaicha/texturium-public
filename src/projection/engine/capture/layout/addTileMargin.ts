import { ID_RENDER_SIZE_PX } from '../../rig/rigTypes';
import { snapTrimToGrid } from './computeScaleUp';
import { DEFAULT_LAYOUT_POLICY } from './layoutPolicy';
import type { FractionRect } from './layoutTypes';

// Snapshot-orientation R5: a measured silhouette box grown by the standard atlas's growth share of the camera's square, so a
// custom tile has room for the strips too.
export function addTileMargin(silhouette: FractionRect): FractionRect {
  return snapTrimToGrid(silhouette, ID_RENDER_SIZE_PX, 1, DEFAULT_LAYOUT_POLICY.trimGrowthShare);
}

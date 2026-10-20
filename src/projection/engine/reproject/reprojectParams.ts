// Fixed engine parameters for reprojection (spec R13-R15, R21; PoC values).
export const SHARPNESS_EXPONENT = 4; // G = cos^4
export const DEPTH_TOLERANCE = 3e-3; // of the normalised depth range (Hunyuan)
export const DEPTH_SLOPE_FACTOR = 1; // slope term sized to the depth-map texel
export const EDGE_THRESHOLD = 80; // Sobel magnitude on depth * 255 that counts as a depth edge
export const BACKGROUND_DEPTH = 0.9999; // normalised depth at or above this is background
export const NEUTRAL_LAYER_VALUE = 0.5;
export const REACH_CAP_FRACTION = 0.1; // Rmax = 10% of the map size (architecture, R40)

export const AUX_VIEW_WEIGHT = 0.01; // R16: aux views enter the blend at this fixed weight (times cos^4)
export const AUX_SKIP_COVERED_FRACTION = 0.99; // R17: skip an aux view when more than this share of its usable texels is covered
export const AUX_BASE_SIZE_PX = 2048; // T, the side of the aux base (data-model)

const MAP_SIZE_SHARE = 0.4;
const CORE_LAYER_COUNT = 6;

// The side t of each core layer, depth map, reach map and brush map: 0.4 of the atlas side (architecture, 2026-10-17).
export function computeMapSizePx(atlasSizePx: number): number {
  return Math.round(MAP_SIZE_SHARE * atlasSizePx);
}

// The side L of each colour layer of the core atlas: the largest core square side, so no tile is reduced (R49).
export function computeColorSizePx(squarePx: readonly number[]): number {
  return Math.max(...squarePx.slice(0, CORE_LAYER_COUNT));
}

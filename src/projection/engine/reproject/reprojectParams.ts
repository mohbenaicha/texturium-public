// Fixed engine parameters for reprojection (spec R13-R15, R21; PoC values).
export const SHARPNESS_EXPONENT = 2; // G = cos^2 * edge taper (R13, R21); PoC: Materialize's falloff
export const DEPTH_TOLERANCE = 3e-3; // of the normalised depth range (Hunyuan)
export const DEPTH_SLOPE_FACTOR = 4; // slope term of 4 depth-map texels per unit of tan(facing angle) (R14)
export const TAPER_MAP_SHARE = 0.2; // the edge taper is this share of the depth-map side wide (R13); PoC: 0 = no fade, as Materialize (tried, looked poor; width floors at 1 px)
export const AUX_FADE_START = 0.1; // PoC: below this strongest core weight the aux views count in full
export const AUX_FADE_END = 0.5; // PoC: from this strongest core weight up the aux views count for nothing; smoothstep between
export const EDGE_THRESHOLD = 80; // Sobel magnitude on depth * 255 that counts as a depth edge
export const BACKGROUND_DEPTH = 0.9999; // normalised depth at or above this is background
export const NEUTRAL_LAYER_VALUE = 0.5;
export const REACH_CAP_FRACTION = 0.1; // Rmax = 10% of the map size (architecture, R40)

export const AUX_VIEW_WEIGHT = 0.01; // R16: aux views enter the blend at this fixed weight (times cos^4)
export const AUX_SKIP_COVERED_FRACTION = 0.99; // R17: skip an aux view when more than this share of its usable texels is covered
export const AUX_BASE_SIZE_PX = 2048; // T, the side of the aux base (data-model)

const REACH_STORAGE_MAX = 255; // a reach value is one byte
const MAP_SIZE_SHARE = 0.4;

// The side t of each core layer, depth map, reach map and brush map: 0.4 of the atlas side (architecture, 2026-10-17).
export function computeMapSizePx(atlasSizePx: number): number {
  return Math.round(MAP_SIZE_SHARE * atlasSizePx);
}

// R13: the width in pixels over which a layer's weight rises from 0 at its edge to full, never more than the 255 px the reach map stores.
export function computeTaperWidthPx(mapSizePx: number): number {
  return Math.max(1, Math.min(REACH_STORAGE_MAX, Math.round(TAPER_MAP_SHARE * mapSizePx)));
}

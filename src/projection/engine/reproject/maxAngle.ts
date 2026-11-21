// R55: the max projection angle of a set, the angle between a surface normal and the direction back toward a core camera beyond
// which that camera no longer projects onto the texel.
export const MAX_ANGLE_RANGE_DEG = { min: 10, max: 90 } as const;
export const DEFAULT_MAX_ANGLE_DEG = 90; // the R13 facing test, as before the setting existed

// A stored or requested angle as the engine uses it: absent or non-finite is the default, anything else is pulled into the range.
export function resolveMaxAngleDeg(degrees: number | undefined): number {
  if (degrees === undefined || !Number.isFinite(degrees)) return DEFAULT_MAX_ANGLE_DEG;
  return Math.min(MAX_ANGLE_RANGE_DEG.max, Math.max(MAX_ANGLE_RANGE_DEG.min, degrees));
}

// The value of the shaders' `uCutCos`: a texel is seen while cos(n, camera axis) is above it. Exactly 0 at 90 degrees (cos 90 degrees
// is 6e-17 in floating point), so the default is the plain "turned toward the camera" test.
export function computeCutCos(maxAngleDeg: number): number {
  return maxAngleDeg >= MAX_ANGLE_RANGE_DEG.max ? 0 : Math.cos((maxAngleDeg * Math.PI) / 180);
}

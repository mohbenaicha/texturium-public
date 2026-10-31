// R53: how much of a stroke a pixel has had. The coverage A of a pixel starts at 0 with the stroke, grows toward the brush falloff
// with every stamp that reaches it and never passes it. The GLSL twin is in weights/shaders/brushStamp.frag.glsl and must stay identical.
export const COVERAGE_FLOW = 0.9; // the share of the gap to the falloff that one radius of travel closes
const COVERAGE_SNAP = 0.001;
export const FULL_EXPOSURE = 10; // a stamp without an exposure: it closes all but 1e-10 of the gap, so alone it moves the gain by S * falloff

// The coverage after a stamp of `exposure` (radii of travel; build-up time counts as travel, mode R10) whose falloff here is `falloff`.
export function raiseCoverage(coverage: number, falloff: number, exposure: number): number {
  if (!(falloff > coverage)) return coverage;
  const next = coverage + (1 - Math.pow(1 - COVERAGE_FLOW, Math.max(0, exposure))) * (falloff - coverage);
  return falloff - next < COVERAGE_SNAP ? falloff : next;
}

// R24: the part of the way from the current gain to its target that a stamp moves it, when the coverage goes from `before` to `after`.
// Applying it stamp after stamp gives the gain T + (b0 - T)(1 - S A) of the whole stroke without remembering b0.
export function computeStepFraction(strength: number, before: number, after: number): number {
  if (!(after > before)) return 0;
  const remaining = 1 - strength * before;
  if (remaining < 1e-6) return 1;
  return Math.min(1, Math.max(0, (strength * (after - before)) / remaining));
}

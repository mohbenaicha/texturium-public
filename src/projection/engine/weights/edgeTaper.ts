// R13: the share of a layer's weight that its distance from its own edge (reach, pixels) allows: 0 at the edge, 1 from `width`
// inward, smooth between. The GLSL twin in reproject/shaders/layerProjection.glsl must stay identical.
export function edgeTaper(reach: number, width: number): number {
  const x = Math.min(1, Math.max(0, reach / width));
  return x * x * (3 - 2 * x);
}

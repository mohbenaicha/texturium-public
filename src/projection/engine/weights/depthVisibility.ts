// R14: the share (0 to 1) of the four depth-map texels around a point that pass the depth test d <= stored + bias, weighted
// bilinearly by the point's position between them. texels is [x0y0, x1y0, x0y1, x1y1]; fraction is the position between the
// texel centres in x and y. The GLSL twin in reproject/shaders/layerProjection.glsl must stay identical.
export function computeDepthVisibility(
  texels: readonly [number, number, number, number],
  depth: number,
  bias: number,
  fraction: readonly [number, number],
): number {
  const [fx, fy] = fraction;
  const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  return texels.reduce((share, stored, i) => share + (depth <= stored + bias ? weights[i]! : 0), 0);
}

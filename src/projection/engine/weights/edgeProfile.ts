const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

// R40: the multiplier a layer's value v (0-1, neutral 0.5) gives at distance r pixels from that layer's edge.
// rmax is the distance at which the profile stops changing. The GLSL twin in reproject/shaders/edgeMultiplier.glsl
// must stay identical.
export function edgeProfile(v: number, r: number, rmax: number): number {
  const p = smoothstep(0, 1, r / rmax); // 0 at the edge, 1 deep inside
  const t = 2 * (v - 0.5);
  if (t >= 0) return 1 + t * p;
  return (1 - Math.abs(t)) ** (1 + 2 * (1 - p));
}

// R40: layer multiplier from the layer value v (neutral 0.5) and the distance r (px) from the layer's edge.
// Must stay identical to weights/edgeProfile.ts.
float edgeMultiplier(float v, float r, float rmax) {
  float x = clamp(r / rmax, 0.0, 1.0);
  float p = x * x * (3.0 - 2.0 * x);
  float t = 2.0 * (v - 0.5);
  if (t >= 0.0) return 1.0 + t * p;
  return pow(1.0 - abs(t), 1.0 + 2.0 * (1.0 - p));
}

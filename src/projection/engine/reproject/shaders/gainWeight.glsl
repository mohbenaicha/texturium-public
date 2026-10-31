// R13: the weight a brush gain b gives a layer. b / 2 is the layer's share of an even two-layer overlap, so this is the odds of that
// share; from `cap` (the gain where the exclusive ramp of R52 starts) it stays flat and the ramp takes the share on to 1.
// Must stay identical to weights/gainWeight.ts.
float gainWeight(float b, float cap) {
  float c = min(b, cap);
  return c / (2.0 - c);
}

// R25: the gain whose weight is `weightRatio` times the neutral weight, at most `cap` so that equalize never enters the exclusive range.
float equalizeTarget(float weightRatio, float cap) {
  float r = clamp(weightRatio, 0.0, gainWeight(cap, cap));
  return 2.0 * r / (1.0 + r);
}

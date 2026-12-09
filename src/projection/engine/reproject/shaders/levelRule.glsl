// Engine R60-R65: how the layer value and the brush make one level. Must stay identical to weights/levelRule.ts. Needs
// gainWeight.glsl in front of it.
float levelToDrag(float level) { return level <= 0.9 ? level : 0.9 + (level - 0.9) * 4.0; }
float levelFromDrag(float coordinate) { return coordinate <= 0.9 ? coordinate : 0.9 + (coordinate - 0.9) / 4.0; }

float storedBrush(float level, float value) { return 1.0 + 2.0 * (level - value); }

// R61: the exclusive ramp of a level.
float levelRamp(float level) {
  float t = clamp((level - 0.9) / 0.1, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

// R65: the highest level another layer may keep where a layer has this exclusiveness.
float holdLevel(float exclusiveness) {
  if (exclusiveness <= 0.0) return 1.0;
  float y = clamp(1.0 - exclusiveness, 0.0, 1.0);
  return 0.9 + 0.1 * (0.5 - sin(asin(1.0 - 2.0 * y) / 3.0));
}

// R60.
float levelWeight(float stored, float value, float edge, float cap) {
  if (stored >= 1.0) return max(0.0, edge + gainWeight(stored, cap) - 1.0);
  return edge * gainWeight(max(0.0, 1.0 + (stored - 1.0) / max(1e-4, 2.0 * value)), cap);
}

// R62.
float equalizeStored(float asked, float value, float edge, float cap) {
  float stored = asked >= edge ? equalizeTarget(asked - edge + 1.0, cap) : 1.0 + (equalizeTarget(asked / edge, cap) - 1.0) * 2.0 * value;
  return clamp(stored, storedBrush(0.0, value), storedBrush(0.9, value));
}

// The six core layers as seen from a world point: projection into each layer's image, facing, depth test and reach.
// Shared by the live blend and the visibility probe so both use one test (R13, R14, R15). Needs viewProjection.glsl in front of it.
uniform sampler2DArray uDepth;
uniform sampler2DArray uReach;
uniform float uTol;
uniform float uSlope;
uniform float uMapSize;
uniform float uCutCos;
uniform float uUseReach;
uniform float uTaper; // px over which a layer's weight rises from 0 at its edge to full (R13)

// R13: the share of a layer's weight its reach allows. Must stay identical to weights/edgeTaper.ts.
float edgeTaper(float reach) {
  float x = clamp(reach / uTaper, 0.0, 1.0);
  return x * x * (3.0 - 2.0 * x);
}

// R14: the share of the four depth texels around uv that pass the depth test, weighted bilinearly. Must stay identical to
// weights/depthVisibility.ts.
float depthVisibility(int i, vec2 uv, float d, float bias) {
  vec2 texel = uv * uMapSize - 0.5;
  vec2 base = floor(texel);
  vec2 f = texel - base;
  ivec2 lo = clamp(ivec2(base), ivec2(0), ivec2(int(uMapSize) - 1));
  ivec2 hi = clamp(ivec2(base) + 1, ivec2(0), ivec2(int(uMapSize) - 1));
  float share = 0.0;
  share += d <= texelFetch(uDepth, ivec3(lo.x, lo.y, i), 0).r + bias ? (1.0 - f.x) * (1.0 - f.y) : 0.0;
  share += d <= texelFetch(uDepth, ivec3(hi.x, lo.y, i), 0).r + bias ? f.x * (1.0 - f.y) : 0.0;
  share += d <= texelFetch(uDepth, ivec3(lo.x, hi.y, i), 0).r + bias ? (1.0 - f.x) * f.y : 0.0;
  share += d <= texelFetch(uDepth, ivec3(hi.x, hi.y, i), 0).r + bias ? f.x * f.y : 0.0;
  return share;
}

// uv is the point's position in layer i's image, 0-1. reach is the layer's reach value there (0 = invalid), in pixels.
// visible is the R14 depth-test share, 0 to 1; the layer sees the point only where it is above 0.
bool layerSees(int i, vec3 world, vec3 N, out vec2 uv, out float cosine, out float reach, out float visible) {
  vec2 p = viewImagePosition(i, world);
  uv = p * 0.5 + 0.5;
  cosine = viewFacingCosine(i, world, N);
  reach = 0.0;
  visible = 0.0;
  if (cosine <= uCutCos || abs(p.x) >= 1.0 || abs(p.y) >= 1.0) return false;
  float range = viewDepthRange(i);
  float d = viewDepth(i, world);
  float slope = viewDepthSlope(i, world, N, cosine);
  float bias = uTol + uSlope * viewTexelFootprint(i, world, uMapSize) * slope / range;
  visible = depthVisibility(i, uv, d, bias);
  if (visible <= 0.0) return false;
  reach = texture(uReach, vec3(uv, float(i))).r * 255.0;
  if (uUseReach > 0.5 && reach < 0.5) return false;
  return true;
}

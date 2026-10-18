// The six core layers as seen from a world point: projection into each layer's image, facing, depth test and reach.
// Shared by the live blend and the visibility probe so both use one test (R13, R14, R15).
uniform sampler2DArray uDepth;
uniform sampler2DArray uReach;
uniform vec3 uPos[6];
uniform vec3 uRight[6];
uniform vec3 uUp[6];
uniform vec3 uFwd[6];
uniform float uHalf[6];
uniform float uNear[6];
uniform float uFar[6];
uniform float uTol;
uniform float uSlope;
uniform float uMapSize;
uniform float uCutCos;
uniform float uUseReach;

// uv is the point's position in layer i's image, 0-1. reach is the layer's reach value there (0 = invalid), in pixels.
bool layerSees(int i, vec3 world, vec3 N, out vec2 uv, out float cosine, out float reach) {
  vec3 rel = world - uPos[i];
  vec2 p = vec2(dot(rel, uRight[i]), dot(rel, uUp[i])) / uHalf[i];
  uv = p * 0.5 + 0.5;
  cosine = dot(N, -uFwd[i]);
  reach = 0.0;
  if (cosine <= uCutCos || abs(p.x) >= 1.0 || abs(p.y) >= 1.0) return false;
  float range = uFar[i] - uNear[i];
  float d = (dot(rel, uFwd[i]) - uNear[i]) / range;
  float tanTheta = sqrt(max(1.0 - cosine * cosine, 0.0)) / cosine;
  float bias = uTol + uSlope * (2.0 * uHalf[i] / uMapSize) * tanTheta / range;
  if (d > texture(uDepth, vec3(uv, float(i))).r + bias) return false;
  reach = texture(uReach, vec3(uv, float(i))).r * 255.0;
  if (uUseReach > 0.5 && reach < 0.5) return false;
  return true;
}

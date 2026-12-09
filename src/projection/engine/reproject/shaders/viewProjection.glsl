// The one mapping between a view, a world point and the view's image (view-projection R4). Its TypeScript twin is
// rig/viewProjection.ts. Up to six views, each a square frustum: orthographic, or a bas-relief view whose rays meet behind
// the model (uShrink > 0). Goes in front of layerProjection.glsl.
uniform vec3 uPos[6];
uniform vec3 uRight[6];
uniform vec3 uUp[6];
uniform vec3 uFwd[6];
uniform float uHalf[6];
uniform float uNear[6];
uniform float uFar[6];
uniform float uPlane[6];
uniform float uShrink[6];

// How much of uHalf view i spans at depth t along its axis: 1 for an orthographic view.
float viewScaleAtDepth(int i, float t) {
  return 1.0 - uShrink[i] * (t - uPlane[i]);
}

float viewLateralScale(int i, vec3 world) {
  return viewScaleAtDepth(i, dot(world - uPos[i], uFwd[i]));
}

// The unit direction in which view i looks at a world point.
vec3 viewRay(int i, vec3 world) {
  if (uShrink[i] == 0.0) return uFwd[i];
  vec3 rel = world - uPos[i];
  float t = dot(rel, uFwd[i]);
  return normalize(uFwd[i] - (uShrink[i] / viewScaleAtDepth(i, t)) * (rel - t * uFwd[i]));
}

// Where a world point falls in view i's image: -1 to 1 inside the view, y upward.
vec2 viewImagePosition(int i, vec3 world) {
  vec3 rel = world - uPos[i];
  return vec2(dot(rel, uRight[i]), dot(rel, uUp[i])) / (uHalf[i] * viewScaleAtDepth(i, dot(rel, uFwd[i])));
}

float viewDepthRange(int i) {
  return uFar[i] - uNear[i];
}

// 0 at the near plane, 1 at the far plane.
float viewDepth(int i, vec3 world) {
  return (dot(world - uPos[i], uFwd[i]) - uNear[i]) / viewDepthRange(i);
}

// The world point at image position p (-1 to 1) and normalised depth.
vec3 viewWorldAt(int i, vec2 p, float depth) {
  float t = uNear[i] + depth * (uFar[i] - uNear[i]);
  float halfAt = uHalf[i] * viewScaleAtDepth(i, t);
  return uPos[i] + uRight[i] * (p.x * halfAt) + uUp[i] * (p.y * halfAt) + uFwd[i] * t;
}

// The cosine of the angle between a normal at a world point and the way back to view i; negative when turned away.
float viewFacingCosine(int i, vec3 world, vec3 N) {
  return dot(N, -viewRay(i, world));
}

// The world width, at a point's depth, of one pixel of a square map of that side.
float viewTexelFootprint(int i, vec3 world, float mapSize) {
  return 2.0 * (uHalf[i] * viewLateralScale(i, world)) / mapSize;
}

// How fast the stored depth changes per unit moved across the image, on the surface through `world` with normal N that faces
// the view with `cosine` (> 0). The map holds depth along the axis, not along the ray.
float viewDepthSlope(int i, vec3 world, vec3 N, float cosine) {
  if (uShrink[i] == 0.0) return sqrt(max(1.0 - cosine * cosine, 0.0)) / cosine;
  float along = dot(N, uFwd[i]);
  return length(N - along * uFwd[i]) * dot(viewRay(i, world), uFwd[i]) / cosine;
}

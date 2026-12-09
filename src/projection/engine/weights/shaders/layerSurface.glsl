// The surface a layer map pixel stands for, from the layer's depth map: shared by the passes that write the brush maps (the mesh
// is not available there, so on a coarse mesh the normals follow its flat faces). Needs LAYER_PROJECTION_GLSL in front.
uniform float uBackground; // normalised depth at or above this is background

vec3 worldAt(int layer, ivec2 px, float depth) {
  vec2 p = (vec2(px) + 0.5) / uMapSize * 2.0 - 1.0;
  return viewWorldAt(layer, p, depth);
}

// A neighbour's surface point; a background neighbour stands in with the centre, which makes the difference one-sided.
vec3 neighbourWorld(int layer, ivec2 px, vec3 centre) {
  ivec2 q = clamp(px, ivec2(0), ivec2(int(uMapSize) - 1));
  float depth = texelFetch(uDepth, ivec3(q, layer), 0).r;
  return depth >= uBackground ? centre : worldAt(layer, q, depth);
}

// Surface normal from the depth map, turned towards the layer's camera. Zero when the pixel has no usable neighbours.
vec3 normalAt(int layer, ivec2 px, vec3 centre) {
  vec3 dx = neighbourWorld(layer, px + ivec2(1, 0), centre) - neighbourWorld(layer, px - ivec2(1, 0), centre);
  vec3 dy = neighbourWorld(layer, px + ivec2(0, 1), centre) - neighbourWorld(layer, px - ivec2(0, 1), centre);
  vec3 n = cross(dx, dy);
  float len = length(n);
  if (len < 1e-12) return vec3(0.0);
  n /= len;
  return viewFacingCosine(layer, centre, n) < 0.0 ? -n : n;
}

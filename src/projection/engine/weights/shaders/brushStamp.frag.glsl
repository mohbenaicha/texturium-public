// One brush stamp on one layer (R24, R25, R27, R53). Runs over the stamp's rectangle of the layer's image. Each pixel's surface point
// comes from the layer's depth map; pixels inside the stamp sphere that the layer uses in the blend (facing within the cutoff,
// reach above 0) raise their stroke coverage and move their gain toward the operation's target, all others keep both. The new gain
// (red) and the new coverage (green) go to a scratch buffer, so every layer of one stamp reads the gains from before the stamp.
// A layer that does not see the stamp point itself is not written at all. Surface normals come from the depth map (the mesh is not
// available here), so on a coarse mesh they follow its flat faces. Needs layerProjection.glsl, edgeMultiplier.glsl and
// gainWeight.glsl in front of it.
uniform sampler2DArray uBrush;
uniform sampler2DArray uCoverage; // R53: the stroke coverage per layer pixel, 0 when the stroke began
uniform int uLayer;
uniform float uActive[6];
uniform float uLayerValue[6];
uniform float uRmax;
uniform float uSharp;
uniform float uBackground; // normalised depth at or above this is background
uniform vec3 uPoint;
uniform float uRadius;
uniform float uHardness;
uniform float uBrushCutCos; // R59: the stamp's own max angle as a cosine, 0 for no limit; tested per pixel only, on top of uCutCos
uniform float uStrength;
uniform float uExposure; // R53: radii of travel (or hold time as travel) this stamp stands for
uniform int uOp; // 0 add, 1 remove, 2 restore, 3 equalize, 4 claim, 5 restore all (the last two are the mask set operations, mask-mode R5)
uniform int uClaimLayer; // claim: the one active layer
uniform float uMinGain;
uniform float uMaxGain;
uniform float uExclusiveGain; // R52: the gain at which a layer turns exclusive; equalize never goes above it
uniform float uFlow; // R53: the share of the gap to the falloff that one radius of travel closes
const float COVERAGE_SNAP = 0.001;

vec3 worldAt(int layer, ivec2 px, float depth) {
  vec2 p = (vec2(px) + 0.5) / uMapSize * 2.0 - 1.0;
  return uPos[layer] + uRight[layer] * (p.x * uHalf[layer]) + uUp[layer] * (p.y * uHalf[layer]) + uFwd[layer] * (uNear[layer] + depth * (uFar[layer] - uNear[layer]));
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
  return dot(n, -uFwd[layer]) < 0.0 ? -n : n;
}

// R24: a layer is written only when it sees the stamp point itself. The point must lie in the layer's image on its visible
// surface (depth test), facing the camera within the cutoff, with the normal taken from the depth map at the point's pixel.
bool layerSeesStampPoint(int layer) {
  vec3 rel = uPoint - uPos[layer];
  vec2 p = vec2(dot(rel, uRight[layer]), dot(rel, uUp[layer])) / uHalf[layer];
  if (abs(p.x) >= 1.0 || abs(p.y) >= 1.0) return false;
  ivec2 q = clamp(ivec2((p * 0.5 + 0.5) * uMapSize), ivec2(0), ivec2(int(uMapSize) - 1));
  float depth = texelFetch(uDepth, ivec3(q, layer), 0).r;
  if (depth >= uBackground) return false;
  vec3 n = normalAt(layer, q, worldAt(layer, q, depth));
  vec2 uv;
  float cosine;
  float reach;
  float visible;
  return layerSees(layer, uPoint, n, uv, cosine, reach, visible);
}

// R53: the coverage after this stamp. Must stay identical to weights/strokeCoverage.ts (raiseCoverage).
float raiseCoverage(float coverage, float falloff, float exposure) {
  if (!(falloff > coverage)) return coverage;
  float next = coverage + (1.0 - pow(1.0 - uFlow, max(exposure, 0.0))) * (falloff - coverage);
  return falloff - next < COVERAGE_SNAP ? falloff : next;
}

// R24: the part of the way to the target that the coverage growing from `before` to `after` moves the gain. Must stay identical to
// weights/strokeCoverage.ts (computeStepFraction).
float stepFraction(float strength, float before, float after) {
  if (!(after > before)) return 0.0;
  float remaining = 1.0 - strength * before;
  if (remaining < 1e-6) return 1.0;
  return clamp(strength * (after - before) / remaining, 0.0, 1.0);
}

// Mask-mode R5: the claim and restore-all stamps. Hard disc, no coverage, no strength: every layer pixel whose surface point lies in the
// sphere is written outright. A claim writes the maximum gain on the active layer and 0 on every other layer, only at points the active
// layer sees (so a disc across its silhouette, or behind an occluder, leaves the other layers there as they were).
float maskOpResult(float old, int op, vec3 world, vec3 n) {
  if (distance(world, uPoint) > uRadius) return old;
  if (op == 5) return 1.0;
  vec2 uv;
  float cosine;
  float reach;
  float visible;
  if (!layerSees(uClaimLayer, world, n, uv, cosine, reach, visible) || cosine <= uBrushCutCos) return old; // R59: a claim obeys the brush angle
  return uLayer == uClaimLayer ? uMaxGain : uMinGain;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float old = texelFetch(uBrush, ivec3(px, uLayer), 0).r;
  float coverage = texelFetch(uCoverage, ivec3(px, uLayer), 0).r;
  float result = old;
  float nextCoverage = coverage;
  float depth = texelFetch(uDepth, ivec3(px, uLayer), 0).r;
  float reach = texelFetch(uReach, ivec3(px, uLayer), 0).r * 255.0;
  if (uOp >= 4) {
    if (depth < uBackground) {
      vec3 maskWorld = worldAt(uLayer, px, depth);
      result = maskOpResult(old, uOp, maskWorld, normalAt(uLayer, px, maskWorld));
    }
    gl_FragColor = vec4(clamp(result, uMinGain, uMaxGain), coverage, 0.0, 1.0);
    return;
  }
  bool usable = depth < uBackground && !(uUseReach > 0.5 && reach < 0.5) && layerSeesStampPoint(uLayer);
  if (usable) {
    vec3 world = worldAt(uLayer, px, depth);
    float dist = distance(world, uPoint);
    vec3 n = normalAt(uLayer, px, world);
    if (dist <= uRadius && dot(n, -uFwd[uLayer]) > max(uCutCos, uBrushCutCos)) {
      float edge = uHardness * uRadius;
      float falloff = dist <= edge ? 1.0 : 1.0 - smoothstep(edge, uRadius, dist);
      nextCoverage = raiseCoverage(coverage, falloff, uExposure);
      float target = old;
      if (uOp == 0) target = uMaxGain;
      else if (uOp == 1) target = uMinGain;
      else if (uOp == 2) target = 1.0; // the neutral gain
      else {
        // Equalize: the mean weight G m beta(b) of the active layers that see this surface point, over this layer's own G m.
        float sum = 0.0;
        float count = 0.0;
        for (int j = 0; j < 6; j++) {
          if (uActive[j] < 0.5) continue;
          vec2 uvJ;
          float cosineJ;
          float reachJ;
          float visibleJ;
          if (!layerSees(j, world, n, uvJ, cosineJ, reachJ, visibleJ)) continue;
          float gain = j == uLayer ? old : texture(uBrush, vec3(uvJ, float(j))).r;
          sum += pow(cosineJ, uSharp) * edgeTaper(reachJ) * visibleJ * edgeMultiplier(uLayerValue[j], reachJ, uRmax) * gainWeight(gain, uExclusiveGain);
          count += 1.0;
        }
        float own = pow(dot(n, -uFwd[uLayer]), uSharp) * edgeTaper(reach) * edgeMultiplier(uLayerValue[uLayer], reach, uRmax);
        if (count > 0.0 && own > 1e-6) target = equalizeTarget(sum / count / own, uExclusiveGain);
      }
      result = old + (target - old) * stepFraction(clamp(uStrength, 0.0, 1.0), coverage, nextCoverage);
    }
  }
  gl_FragColor = vec4(clamp(result, uMinGain, uMaxGain), nextCoverage, 0.0, 1.0);
}

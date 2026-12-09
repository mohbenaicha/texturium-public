// One brush stamp on one layer (R24, R25, R27, R53). Runs over the stamp's rectangle of the layer's image. Each pixel's surface point
// comes from the layer's depth map; pixels inside the stamp sphere that the layer uses in the blend (facing within the cutoff,
// reach above 0) raise their stroke coverage and move their gain toward the operation's target, all others keep both. The new gain
// (red) and the new coverage (green) go to a scratch buffer, so every layer of one stamp reads the gains from before the stamp.
// A layer that does not see the stamp point itself is not written at all. Needs LAYER_PROJECTION_GLSL, edgeMultiplier.glsl,
// gainWeight.glsl, levelRule.glsl and layerSurface.glsl in front of it. In a level set (LEVEL_BLEND, engine R60-R65) the targets
// are levels, and op 6 lowers a layer that is not active where an active one takes over.
uniform sampler2DArray uBrush;
uniform sampler2DArray uCoverage; // R53: the stroke coverage per layer pixel, 0 when the stroke began
uniform int uLayer;
uniform float uActive[6];
uniform float uLayerValue[6];
uniform float uRmax;
uniform float uSharp;
uniform vec3 uPoint;
uniform float uRadius;
uniform float uHardness;
uniform float uBrushCutCos; // R59: the stamp's own max angle as a cosine, 0 for no limit; tested per pixel only, on top of uCutCos
uniform float uStrength;
uniform float uExposure; // R53: radii of travel (or hold time as travel) this stamp stands for
uniform int uOp; // 0 add, 1 remove, 2 restore, 3 equalize, 4 claim, 5 restore all (mask sets, mask-mode R5), 6 yield (level sets, R65)
uniform int uClaimLayer; // claim: the one active layer
uniform float uMinGain;
uniform float uMaxGain;
uniform float uExclusiveGain; // R52: the gain at which a layer turns exclusive; equalize never goes above it
uniform float uFlow; // R53: the share of the gap to the falloff that one radius of travel closes
const float COVERAGE_SNAP = 0.001;

// R24: a layer is written only when it sees the stamp point itself. The point must lie in the layer's image on its visible
// surface (depth test), facing the camera within the cutoff, with the normal taken from the depth map at the point's pixel.
bool layerSeesStampPoint(int layer) {
  vec2 p = viewImagePosition(layer, uPoint);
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
  float stored = texelFetch(uCoverage, ivec3(px, uLayer), 0).r;
  // R65: a stroke covers a spot separately for raising (kept positive) and for yielding (kept negative), so a layer it
  // raised can still yield to the next layer it raises.
  float coverage = max(uOp == 6 ? -stored : stored, 0.0);
  float result = old;
  float nextCoverage = stored;
  float depth = texelFetch(uDepth, ivec3(px, uLayer), 0).r;
  float reach = texelFetch(uReach, ivec3(px, uLayer), 0).r * 255.0;
  if (uOp == 4 || uOp == 5) {
    if (depth < uBackground) {
      vec3 maskWorld = worldAt(uLayer, px, depth);
      result = maskOpResult(old, uOp, maskWorld, normalAt(uLayer, px, maskWorld));
    }
    gl_FragColor = vec4(clamp(result, uMinGain, uMaxGain), coverage, 0.0, 1.0);
    return;
  }
  float lowest = uMinGain;
  float highest = uMaxGain;
#ifdef LEVEL_BLEND
  float value = uLayerValue[uLayer];
  lowest = storedBrush(0.0, value);
  highest = storedBrush(1.0, value);
  if (uOp == 6) {
    if (depth < uBackground && !(uUseReach > 0.5 && reach < 0.5)) {
      vec3 world = worldAt(uLayer, px, depth);
      float dist = distance(world, uPoint);
      vec3 n = normalAt(uLayer, px, world);
      if (dist <= uRadius && viewFacingCosine(uLayer, world, n) > uCutCos) {
        float edge = uHardness * uRadius;
        float falloff = dist <= edge ? 1.0 : 1.0 - smoothstep(edge, uRadius, dist);
        float reached = raiseCoverage(coverage, falloff, uExposure);
        float taking = 0.0;
        for (int j = 0; j < 6; j++) {
          if (uActive[j] < 0.5) continue;
          vec2 uvJ;
          float cosineJ;
          float reachJ;
          float visibleJ;
          // R59: the stamp's angle limit is the raising layer's: one the brush cannot act on here takes nothing.
          if (!layerSees(j, world, n, uvJ, cosineJ, reachJ, visibleJ) || cosineJ <= uBrushCutCos) continue;
          float levelJ = uLayerValue[j] + 0.5 * (texture(uBrush, vec3(uvJ, float(j))).r - 1.0);
          taking = max(taking, levelRamp(levelJ) * visibleJ);
        }
        float cap = storedBrush(holdLevel(taking), value);
        if (taking > 0.0 && old > cap) {
          result = old + (cap - old) * stepFraction(clamp(uStrength, 0.0, 1.0), coverage, reached);
          nextCoverage = -reached;
        }
      }
    }
    gl_FragColor = vec4(result, nextCoverage, 0.0, 1.0);
    return;
  }
#endif
  bool usable = depth < uBackground && !(uUseReach > 0.5 && reach < 0.5) && layerSeesStampPoint(uLayer);
  if (usable) {
    vec3 world = worldAt(uLayer, px, depth);
    float dist = distance(world, uPoint);
    vec3 n = normalAt(uLayer, px, world);
    if (dist <= uRadius && viewFacingCosine(uLayer, world, n) > max(uCutCos, uBrushCutCos)) {
      float edge = uHardness * uRadius;
      float falloff = dist <= edge ? 1.0 : 1.0 - smoothstep(edge, uRadius, dist);
      nextCoverage = raiseCoverage(coverage, falloff, uExposure);
      float target = old;
      if (uOp == 0) target = highest;
      else if (uOp == 1) target = lowest;
      else if (uOp == 2) target = 1.0; // the neutral gain: unbrushed
      else {
        // Equalize: the mean weight G m beta(b) of the active layers that see this surface point, over this layer's own G m.
        float sum = 0.0;
        float sumSquares = 0.0;
        for (int j = 0; j < 6; j++) {
          if (uActive[j] < 0.5) continue;
          vec2 uvJ;
          float cosineJ;
          float reachJ;
          float visibleJ;
          if (!layerSees(j, world, n, uvJ, cosineJ, reachJ, visibleJ)) continue;
          float gain = j == uLayer ? old : texture(uBrush, vec3(uvJ, float(j))).r;
          float geometryJ = pow(cosineJ, uSharp) * edgeTaper(reachJ) * visibleJ;
          float edgeJ = edgeMultiplier(uLayerValue[j], reachJ, uRmax);
#ifdef LEVEL_BLEND
          float weightJ = geometryJ * levelWeight(gain, uLayerValue[j], edgeJ, uExclusiveGain);
#else
          float weightJ = geometryJ * edgeJ * gainWeight(gain, uExclusiveGain);
#endif
          sum += weightJ;
          sumSquares += weightJ * weightJ;
        }
        float geometry = pow(viewFacingCosine(uLayer, world, n), uSharp) * edgeTaper(reach);
        float edgeOwn = edgeMultiplier(uLayerValue[uLayer], reach, uRmax);
#ifdef LEVEL_BLEND
        if (sum > 1e-9 && geometry > 1e-6) target = equalizeStored(sumSquares / sum / geometry, value, edgeOwn, uExclusiveGain);
#else
        if (sum > 1e-9 && geometry * edgeOwn > 1e-6) target = equalizeTarget(sumSquares / sum / (geometry * edgeOwn), uExclusiveGain);
#endif
      }
      result = old + (target - old) * stepFraction(clamp(uStrength, 0.0, 1.0), coverage, nextCoverage);
    }
  }
  gl_FragColor = vec4(clamp(result, lowest, highest), nextCoverage, 0.0, 1.0);
}

// One brush stamp on one layer (R24, R25, R27). Runs over the stamp's rectangle of the layer's image. Each pixel's surface point
// comes from the layer's depth map; pixels inside the stamp sphere that the layer uses in the blend (facing within the cutoff,
// reach above 0) get a new gain, all others keep theirs. The new gains go to a scratch buffer, so every layer of one stamp
// reads the gains from before the stamp. A layer that does not see the stamp point itself is not written at all. Surface normals
// come from the depth map (the mesh is not available here), so on a coarse mesh they follow its flat faces. Needs
// layerProjection.glsl and edgeMultiplier.glsl in front of it.
uniform sampler2DArray uBrush;
uniform int uLayer;
uniform float uActive[6];
uniform float uLayerValue[6];
uniform float uRmax;
uniform float uSharp;
uniform float uBackground; // normalised depth at or above this is background
uniform vec3 uPoint;
uniform float uRadius;
uniform float uHardness;
uniform float uStrength;
uniform int uOp; // 0 add, 1 remove, 2 restore, 3 equalize
uniform float uMinGain;
uniform float uMaxGain;
uniform float uExclusiveGain; // R52: the gain at which a layer turns exclusive; equalize never goes above it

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

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float old = texelFetch(uBrush, ivec3(px, uLayer), 0).r;
  float result = old;
  float depth = texelFetch(uDepth, ivec3(px, uLayer), 0).r;
  float reach = texelFetch(uReach, ivec3(px, uLayer), 0).r * 255.0;
  bool usable = depth < uBackground && !(uUseReach > 0.5 && reach < 0.5) && layerSeesStampPoint(uLayer);
  if (usable) {
    vec3 world = worldAt(uLayer, px, depth);
    float dist = distance(world, uPoint);
    vec3 n = normalAt(uLayer, px, world);
    if (dist <= uRadius && dot(n, -uFwd[uLayer]) > uCutCos) {
      float edge = uHardness * uRadius;
      float falloff = dist <= edge ? 1.0 : 1.0 - smoothstep(edge, uRadius, dist);
      float amount = uStrength * falloff;
      if (uOp == 0) result = old + amount;
      else if (uOp == 1) result = old - amount;
      else if (uOp == 2) result = mix(old, 1.0, clamp(amount, 0.0, 1.0));
      else {
        // Equalize: the mean weight G m b of the active layers that see this surface point, over this layer's own G m.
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
          sum += pow(cosineJ, uSharp) * edgeTaper(reachJ) * visibleJ * edgeMultiplier(uLayerValue[j], reachJ, uRmax) * gain;
          count += 1.0;
        }
        float own = pow(dot(n, -uFwd[uLayer]), uSharp) * edgeTaper(reach) * edgeMultiplier(uLayerValue[uLayer], reach, uRmax);
        if (count > 0.0 && own > 1e-6) result = mix(old, sum / count / own, clamp(amount, 0.0, 1.0));
      }
    }
  }
  // R52: equalize stops below the exclusive range; the other modes may reach the top.
  float maxGain = uOp == 3 ? uExclusiveGain : uMaxGain;
  gl_FragColor = vec4(clamp(result, uMinGain, maxGain), 0.0, 0.0, 1.0);}

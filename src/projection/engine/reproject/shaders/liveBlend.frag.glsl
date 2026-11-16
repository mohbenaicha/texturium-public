// Live blend of the six core layers: w = G * m * beta(b) with G = cos * edge taper and beta the gain weight of gainWeight.glsl, blended in linear light (R13, R19, R24), plus the aux base scaled by
// rho = sum(G m) / sum(G) so that lowering a layer does not let the aux views take over its texels (R16, R42). The brush gain
// b is left out of rho on purpose: painting a layer away lets the aux base show (architecture, Brush).
// colour = (sum(w c) + rho A_wc) / (sum(w) + rho A_w).
in vec3 vWorld;
in vec3 vN;
in vec2 vUv;
uniform sampler2DArray uCoreAtlas;
uniform sampler2DArray uBrush; // brush gain b per layer in the layer's image space, 1 where nothing is painted
uniform sampler2D uAuxBase; // rgb = sum of weight * colour, a = sum of weight, already including the 0.01 weight
uniform float uLayerValue[6];
uniform float uRmax;
uniform float uColorSize; // L, the side of a colour layer of uCoreAtlas; uMapSize is the side of the depth, reach and brush maps
uniform float uSharp;
uniform vec2 uAuxFade; // PoC: the strongest core weight at which aux views stop counting in full (x) and stop counting at all (y)
uniform vec3 uBg;
uniform float uUnlit;

uniform float uExclusiveValue; // R52: the layer value at which a layer turns exclusive
uniform float uExclusiveGain; // R52: the brush gain at which a layer turns exclusive
uniform float uMaxGain;
#ifdef WEIGHT_SHARE
uniform int uShareLayer; // R54: the layer whose share of the blend is drawn as grey instead of the colour
#endif

// R52: 0 below start, 1 at end, smooth between. Must stay identical to weights/layerExclusivity.ts.
float exclusiveRamp(float x, float start, float end) {
  float t = clamp((x - start) / (end - start), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

void main() {
  // A mesh without normals has vN = 0: its face normal (toward the viewer, from the screen derivatives) stands in.
  vec3 faceN = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 N = dot(vN, vN) > 1e-12 ? normalize(vN) : faceN;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  float shareW = 0.0; // R54: the weight of the layer asked for
  float gsum = 0.0;
  float gmsum = 0.0;
  // First pass: which layers see the point, their weights before exclusivity, and the strongest exclusive layer (R52).
  float present[6];
  vec2 uvs[6];
  float lods[6];
  float gms[6];
  float gains[6];
  float exclusive[6];
  float strongest = 0.0;
  float strongestWeight = 0.0; // the largest G of any core layer here, before exclusivity
  for (int i = 0; i < 6; i++) {
    present[i] = 0.0;
    // The mip level comes from derivatives, taken before any branch so they stay defined.
    vec2 imageUv = vec2(dot(vWorld - uPos[i], uRight[i]), dot(vWorld - uPos[i], uUp[i])) / uHalf[i] * 0.5 + 0.5;
    vec2 dx = dFdx(imageUv * uColorSize);
    vec2 dy = dFdy(imageUv * uColorSize);
    float lod = clamp(0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6)), 0.0, 8.0);

    vec2 uv;
    float cosine;
    float reach;
    float visible;
    if (!layerSees(i, vWorld, N, uv, cosine, reach, visible)) continue;
    float g = pow(cosine, uSharp) * edgeTaper(reach) * visible; // the taper and the soft depth test are in G, so rho below is not changed by them
    float gm = g * edgeMultiplier(uLayerValue[i], reach, uRmax);
    vec2 brushInset = vec2(0.5 / uMapSize);
    float gain = texture(uBrush, vec3(clamp(uv, brushInset, 1.0 - brushInset), float(i))).r;
    present[i] = 1.0;
    uvs[i] = uv;
    lods[i] = lod;
    gms[i] = gm;
    gains[i] = gain;
    exclusive[i] = max(exclusiveRamp(uLayerValue[i], uExclusiveValue, 1.0), exclusiveRamp(gain, uExclusiveGain, uMaxGain)) * visible;
    strongest = max(strongest, exclusive[i]);
    gsum += g;
    gmsum += gm;
    strongestWeight = max(strongestWeight, g);
  }
  // Second pass: an exclusive layer keeps its weight and takes the others' away, gradually below full exclusiveness (R52).
  vec2 colorInset = vec2(0.5 / uColorSize);
  for (int i = 0; i < 6; i++) {
    if (present[i] < 0.5) continue;
    float w = gms[i] * gainWeight(gains[i], uExclusiveGain) * clamp(1.0 - strongest + exclusive[i], 0.0, 1.0);
    acc += textureLod(uCoreAtlas, vec3(clamp(uvs[i], colorInset, 1.0 - colorInset), float(i)), lods[i]).rgb * w;
    wsum += w;
#ifdef WEIGHT_SHARE
    if (i == uShareLayer) shareW = w;
#endif
  }
  float rho = (gsum > 1e-8 ? gmsum / gsum : 1.0) * (1.0 - strongest) // no aux share where a layer is exclusive
    * (1.0 - smoothstep(uAuxFade.x, uAuxFade.y, strongestWeight)); // aux fades in only as the core layers' best weight falls away (Materialize's side-view fade)
  vec4 aux = texture(uAuxBase, vUv);
  float denominator = wsum + rho * aux.a;
#ifdef WEIGHT_SHARE
  // R54: the layer's share of the blend, grey 0 to 1; a point the layer does not see has shareW = 0. No shading, no colour space step.
  gl_FragColor = vec4(vec3(denominator > 1e-8 ? clamp(shareW / denominator, 0.0, 1.0) : 0.0), 1.0);
  return;
#endif
  bool reached = denominator > 1e-8 || aux.a > 1e-8;
  vec3 colour = uBg;
  if (denominator > 1e-8) colour = (acc + rho * aux.rgb) / denominator;
  else if (aux.a > 1e-8) colour = aux.rgb / aux.a;
  float shade = uUnlit > 0.5 ? 1.0 : 0.8 + 0.2 * dot(N, normalize(vec3(0.3, 0.8, 0.5)));
#ifdef BAKE_UV
  // Bake: alpha tells the CPU which texels got weight (255) and which are mesh texels no view reached (153), so the
  // colour and the "reached" flag come from one pass.
  gl_FragColor = vec4(colour * shade, reached ? 1.0 : 0.6);
#else
  gl_FragColor = vec4(colour * shade, 1.0);
#endif
  #include <colorspace_fragment>
}

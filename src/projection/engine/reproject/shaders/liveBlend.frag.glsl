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
uniform float uExistingMode; // engine R57, display only: 0 off; 1 shows the start image where no layer reaches; 2 shows the existing masks' labels
uniform sampler2D uExisting; // the resident start image (RGBA8, sRGB, row 0 is v = 0)
uniform sampler2D uExistingLabels; // one byte per texel: a palette label or 255
uniform vec3 uExistingPalette[32];

uniform float uExclusiveValue; // R52: the layer value at which a layer turns exclusive
uniform float uExclusiveGain; // R52: the brush gain at which a layer turns exclusive
uniform float uMaxGain;
#ifdef HARD_BLEND
uniform sampler2D uUnderlay; // mask-mode R9: the albedo picture in force, sampled in UV
uniform float uMaskOpacity; // 1 shows the mask colour only; the bake always uses 1
#endif
#ifdef WEIGHT_SHARE
uniform int uShareLayer; // R54: the layer whose share of the blend is drawn as grey instead of the colour
#endif
#ifdef LEVEL_BLEND
uniform float uRaise; // R65: 1 while an upward drag is open
uniform int uOrder[6]; // R65: the layers a drag moves come first, so the hold is known when the others are reached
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
  float weights[6]; // before exclusivity
  float exclusive[6];
#ifdef LEVEL_BLEND
  float taking = 0.0; // R65: how exclusive a moved layer is here, at most
#endif
  float strongest = 0.0;
  float strongestWeight = 0.0; // the largest G of any core layer here, before exclusivity
#ifdef HARD_BLEND
  int winner = -1; // mask-mode R3: the layer whose colour the texel shows, found by (tier, weight, index)
  float bestTier = 0.0;
  float bestWeight = -1.0;
  vec3 winnerColour = vec3(0.0);
#endif
  // R68: one pass over the layers. Keeping their values in arrays for a second pass costs several ms a frame on the GPU.
  for (int k = 0; k < 6; k++) {
#ifdef LEVEL_BLEND
    int i = uOrder[k];
#else
    int i = k;
#endif
    present[i] = 0.0;
    // The mip level comes from derivatives, taken before any branch so they stay defined.
    vec2 imageUv = viewImagePosition(i, vWorld) * 0.5 + 0.5;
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
#ifdef HARD_BLEND
    // Must stay identical to weights/hardBlendWinner.ts. Tier 0: a none pixel (alpha 0) or a dead brush gain; 2: a claim; 1: competes. The first layer in index order wins a tie.
    vec4 texel = textureLod(uCoreAtlas, vec3(clamp(uv, vec2(0.5 / uColorSize), vec2(1.0 - 0.5 / uColorSize)), float(i)), 0.0);
    float tier = (texel.a < 0.5 || gain <= 0.5) ? 0.0 : (((gain >= 1.5 || uLayerValue[i] >= 0.95) && g > 0.001) ? 2.0 : 1.0);
    float hardWeight = gm * gainWeight(gain, uExclusiveGain);
    if (tier > 0.0 && (tier > bestTier || (tier == bestTier && hardWeight > bestWeight))) {
      winner = i;
      bestTier = tier;
      bestWeight = hardWeight;
      winnerColour = texel.rgb;
    }
    continue;
#endif
    present[i] = 1.0;
    uvs[i] = uv;
    lods[i] = lod;
#ifdef LEVEL_BLEND
    float level = draggedLevel(i, gain, uLayerValue[i]);
    bool moved = uDragged[i] > 0.5;
    // R65: while an upward drag is open, a layer it does not move is shown held where a moved one takes over. A hold is never
    // below the exclusive start, 0.9.
    if (uRaise > 0.5 && !moved && level > 0.9) level = min(level, holdLevel(taking));
    weights[i] = g * levelWeight(storedBrush(level, uLayerValue[i]), uLayerValue[i], edgeMultiplier(uLayerValue[i], reach, uRmax), uExclusiveGain);
    exclusive[i] = levelRamp(level) * visible;
    if (moved) taking = max(taking, exclusive[i]);
#else
    weights[i] = gm * gainWeight(gain, uExclusiveGain);
    exclusive[i] = max(exclusiveRamp(uLayerValue[i], uExclusiveValue, 1.0), exclusiveRamp(gain, uExclusiveGain, uMaxGain)) * visible;
#endif
    strongest = max(strongest, exclusive[i]);
    gsum += g;
    gmsum += gm;
    strongestWeight = max(strongestWeight, g);
  }
#ifdef HARD_BLEND
  // mask-mode R3: the winner's colour exactly (no sum, no aux base, no exclusivity); no winner is an uncovered texel. The weight preview draws the ownership of the layer asked for.
#ifdef WEIGHT_SHARE
  gl_FragColor = vec4(vec3(winner == uShareLayer ? 1.0 : 0.0), 1.0);
  return;
#else
  bool hardReached = winner >= 0;
  float hardShade = uUnlit > 0.5 ? 1.0 : 0.8 + 0.2 * dot(N, normalize(vec3(0.3, 0.8, 0.5)));
  vec3 hardColour = hardReached ? winnerColour : uBg;
#ifndef BAKE_UV
  if (!hardReached && uExistingMode > 1.5) {
    int existingLabel = int(texture(uExistingLabels, vUv).r * 255.0 + 0.5); // 255 (no mask) and anything over 31 keep the background
    if (existingLabel < 32) hardColour = uExistingPalette[existingLabel];
  }
  if (uMaskOpacity < 0.999) hardColour = mix(texture(uUnderlay, vUv).rgb, hardColour, uMaskOpacity); // display only, never in the bake (mask-mode R9)
#endif
#ifdef BAKE_UV
  gl_FragColor = vec4(hardColour * hardShade, hardReached ? 1.0 : 0.6);
#else
  gl_FragColor = vec4(hardColour * hardShade, 1.0);
#endif
  #include <colorspace_fragment>
  return;
#endif
#endif
  // Second pass: an exclusive layer keeps its weight and takes the others' away, gradually below full exclusiveness (R52).
  vec2 colorInset = vec2(0.5 / uColorSize);
  for (int i = 0; i < 6; i++) {
    if (present[i] < 0.5) continue;
    float w = weights[i] * clamp(1.0 - strongest + exclusive[i], 0.0, 1.0);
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
#ifndef BAKE_UV
  if (!reached && uExistingMode > 0.5 && uExistingMode < 1.5) colour = texture(uExisting, vUv).rgb;
#endif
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

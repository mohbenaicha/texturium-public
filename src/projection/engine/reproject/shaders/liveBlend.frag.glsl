// Live blend of the six core layers: w = G * m * b, blended in linear light (R13, R19, R24), plus the aux base scaled by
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
uniform vec3 uBg;
uniform float uUnlit;

void main() {
  // A mesh without normals has vN = 0: its face normal (toward the viewer, from the screen derivatives) stands in.
  vec3 faceN = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 N = dot(vN, vN) > 1e-12 ? normalize(vN) : faceN;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  float gsum = 0.0;
  float gmsum = 0.0;
  for (int i = 0; i < 6; i++) {
    // The mip level comes from derivatives, taken before any branch so they stay defined.
    vec2 imageUv = vec2(dot(vWorld - uPos[i], uRight[i]), dot(vWorld - uPos[i], uUp[i])) / uHalf[i] * 0.5 + 0.5;
    vec2 dx = dFdx(imageUv * uColorSize);
    vec2 dy = dFdy(imageUv * uColorSize);
    float lod = clamp(0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6)), 0.0, 8.0);

    vec2 uv;
    float cosine;
    float reach;
    if (!layerSees(i, vWorld, N, uv, cosine, reach)) continue;
    float g = pow(cosine, uSharp);
    float gm = g * edgeMultiplier(uLayerValue[i], reach, uRmax);
    vec2 brushInset = vec2(0.5 / uMapSize);
    vec2 colorInset = vec2(0.5 / uColorSize);
    float w = gm * texture(uBrush, vec3(clamp(uv, brushInset, 1.0 - brushInset), float(i))).r;
    acc += textureLod(uCoreAtlas, vec3(clamp(uv, colorInset, 1.0 - colorInset), float(i)), lod).rgb * w;
    wsum += w;
    gsum += g;
    gmsum += gm;
  }
  float rho = gsum > 1e-8 ? gmsum / gsum : 1.0;
  vec4 aux = texture(uAuxBase, vUv);
  float denominator = wsum + rho * aux.a;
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

// UV-space geometric weights of four core layers per pass (R43): channel k holds layer uFirstLayer + k, 0 where the layer does
// not see the texel (same visibility test as the blend), otherwise G = cos * edge taper (R13) but at least 1/255 so that "seen" survives the byte.
in vec3 vWorld;
in vec3 vN;
uniform float uFirstLayer;
uniform float uSharp;

void main() {
  vec3 N = normalize(vN);
  vec4 weights = vec4(0.0);
  for (int i = 0; i < 6; i++) {
    int k = i - int(uFirstLayer);
    if (k < 0 || k > 3) continue;
    vec2 imageUv;
    float cosine;
    float reach;
    float visible;
    if (!layerSees(i, vWorld, N, imageUv, cosine, reach, visible)) continue;
    weights[k] = max(pow(cosine, uSharp) * edgeTaper(reach) * visible, 1.0 / 255.0);
  }
  gl_FragColor = weights;
}

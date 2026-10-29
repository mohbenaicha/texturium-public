// UV-space flag: 1 where any of the six core layers sees the texel (R17 skip rule start state).
in vec3 vWorld;
in vec3 vN;

void main() {
  vec3 N = normalize(vN);
  vec2 imageUv;
  float cosine;
  float reach;
  float visible;
  for (int i = 0; i < 6; i++) {
    if (layerSees(i, vWorld, N, imageUv, cosine, reach, visible)) {
      gl_FragColor = vec4(1.0);
      return;
    }
  }
  discard;
}

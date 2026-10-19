// Mode R16: white where layer uLayer sees the surface point (the same visibility and cutoff rule as the blend), black elsewhere.
// Unlit and independent of the layer values and brushes, so the flash is one brightness whatever the layer's weight.
in vec3 vWorld;
in vec3 vN;
uniform int uLayer;

void main() {
  vec2 imageUv;
  float cosine;
  float reach;
  float seen = layerSees(uLayer, vWorld, normalize(vN), imageUv, cosine, reach) ? 1.0 : 0.0;
  gl_FragColor = vec4(vec3(seen), 1.0);
}

// Mode R16: a light tint where layer uLayer sees the surface point (the same visibility and cutoff rule as the blend), clear elsewhere.
// Laid over the model's own look by the viewport, so the texture stays visible. Independent of the layer values and brushes, so the tint is one
// strength whatever the layer's weight; uStrength is the flash's current opacity times the tint's top strength.
in vec3 vWorld;
in vec3 vN;
uniform int uLayer;
uniform float uStrength;
uniform vec3 uTint;

void main() {
  vec2 imageUv;
  float cosine;
  float reach;
  float visible;
  // A mesh without normals has vN = 0: its face normal (from the screen derivatives) stands in, as in the live blend.
  vec3 faceN = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 N = dot(vN, vN) > 1e-12 ? normalize(vN) : faceN;
  float seen = layerSees(uLayer, vWorld, N, imageUv, cosine, reach, visible) ? 1.0 : 0.0;
  gl_FragColor = vec4(uTint * seen, seen * uStrength);
}

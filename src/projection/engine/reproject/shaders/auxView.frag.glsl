// One aux view in UV space (R16, R17). The view is camera 0 of layerProjection.glsl, with its own depth and reach maps.
// Flag mode writes 1 where the view can contribute (the "usable" texels); otherwise (colour * w, w) with w = 0.01 * cos^4,
// to be added into the aux base. The tile is sRGB, so the sums are in linear light.
in vec3 vWorld;
in vec3 vN;
uniform sampler2D uAuxTile;
uniform float uTileSize;
uniform float uAuxWeight;
uniform float uSharp;
uniform float uFlagOnly;

void main() {
  vec3 N = normalize(vN);
  vec2 imageUv;
  float cosine;
  float reach;
  float visible;
  if (!layerSees(0, vWorld, N, imageUv, cosine, reach, visible)) discard;
  if (uFlagOnly > 0.5) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec2 inset = vec2(0.5 / uTileSize);
  vec3 colour = texture(uAuxTile, clamp(imageUv, inset, 1.0 - inset)).rgb;
  float w = uAuxWeight * pow(cosine, uSharp);
  gl_FragColor = vec4(colour * w, w);
}

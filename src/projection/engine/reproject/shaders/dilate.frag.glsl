// One dilation pass (R30): an empty texel (alpha 0) takes the mean of the filled texels in its 5x5 neighbourhood; filled texels
// are copied unchanged. Bytes are copied raw, with no colour conversion, so nothing outside the border changes.
uniform sampler2D uSource;
uniform float uSize;

void main() {
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 own = texelFetch(uSource, here, 0);
  if (own.a > 0.5) {
    gl_FragColor = own;
    return;
  }
  int size = int(uSize);
  vec3 sum = vec3(0.0);
  float count = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      ivec2 there = here + ivec2(x, y);
      if (there.x < 0 || there.y < 0 || there.x >= size || there.y >= size) continue;
      vec4 other = texelFetch(uSource, there, 0);
      if (other.a > 0.5) {
        sum += other.rgb;
        count += 1.0;
      }
    }
  }
  gl_FragColor = count > 0.0 ? vec4(sum / count, 1.0) : own;
}

// One dilation pass (R30): an empty texel (alpha 0) takes the mean of the filled texels in its 5x5 neighbourhood; filled texels
// are copied unchanged. Bytes are copied raw, with no colour conversion, so nothing outside the border changes.
uniform sampler2D uSource;
uniform float uSize;
uniform float uPick; // 1 (mask-mode R11): an empty texel takes the colour of its nearest filled neighbour instead of the mean; ties go to the lower texel index (the loop visits them in index order)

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
  float nearest = 1e9;
  vec3 nearestColour = vec3(0.0);
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      ivec2 there = here + ivec2(x, y);
      if (there.x < 0 || there.y < 0 || there.x >= size || there.y >= size) continue;
      vec4 other = texelFetch(uSource, there, 0);
      if (other.a > 0.5) {
        sum += other.rgb;
        count += 1.0;
        float distanceSquared = float(x * x + y * y);
        if (distanceSquared < nearest) {
          nearest = distanceSquared;
          nearestColour = other.rgb;
        }
      }
    }
  }
  gl_FragColor = count > 0.0 ? vec4(uPick > 0.5 ? nearestColour : sum / count, 1.0) : own;
}

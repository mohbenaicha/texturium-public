// Reads one 64x64 tile of one brush layer into a small float target. Pixels past the map edge read as the neutral gain 1,
// the padding of edge tiles (data-model).
uniform sampler2DArray uBrush;
uniform ivec2 uOrigin; // the tile's first pixel in the layer
uniform int uLayer;
uniform int uMapSize;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + uOrigin;
  bool inside = p.x < uMapSize && p.y < uMapSize;
  gl_FragColor = vec4(inside ? texelFetch(uBrush, ivec3(p, uLayer), 0).r : 1.0, 0.0, 0.0, 1.0);
}

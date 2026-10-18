// Writes one 64x64 tile (a half-float texture) into one brush layer. The pass is scissored to the tile.
uniform sampler2D uTile;
uniform ivec2 uOrigin;

void main() {
  gl_FragColor = vec4(texelFetch(uTile, ivec2(gl_FragCoord.xy) - uOrigin, 0).r, 0.0, 0.0, 1.0);
}

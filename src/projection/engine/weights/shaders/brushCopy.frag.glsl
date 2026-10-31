// Copies one channel of one layer of an array texture pixel for pixel into red (the new gains and the new coverage of a stamp go from
// the scratch into the brush maps and the coverage buffer).
uniform sampler2DArray uSource;
uniform int uLayer;
uniform int uChannel; // 0 red, 1 green

void main() {
  vec2 texel = texelFetch(uSource, ivec3(ivec2(gl_FragCoord.xy), uLayer), 0).rg;
  gl_FragColor = vec4(uChannel == 0 ? texel.r : texel.g, 0.0, 0.0, 1.0);
}

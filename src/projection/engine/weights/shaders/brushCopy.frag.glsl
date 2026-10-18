// Copies one layer of an array texture pixel for pixel (the new gains of a stamp go from the scratch into the brush maps).
uniform sampler2DArray uSource;
uniform int uLayer;

void main() {
  gl_FragColor = vec4(texelFetch(uSource, ivec3(ivec2(gl_FragCoord.xy), uLayer), 0).r, 0.0, 0.0, 1.0);}

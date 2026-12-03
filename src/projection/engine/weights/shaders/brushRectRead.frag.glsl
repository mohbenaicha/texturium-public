// Copies a rectangle of one brush layer pixel for pixel into a target of the rectangle's size, for an asynchronous read.
uniform sampler2DArray uBrush;
uniform ivec2 uOrigin; // the rectangle's first pixel in the layer
uniform int uLayer;

void main() {
  gl_FragColor = vec4(texelFetch(uBrush, ivec3(ivec2(gl_FragCoord.xy) + uOrigin, uLayer), 0).r, 0.0, 0.0, 1.0);
}

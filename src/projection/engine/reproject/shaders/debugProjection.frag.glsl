// Debug projection (R32): white where any camera reaches the surface point, black elsewhere, unlit. The reach test ran in
// UV space into uCoverage (an 8-bit texture), so no lighting or colour conversion applies here.
in vec2 vUv;
uniform sampler2D uCoverage;

void main() {
  gl_FragColor = vec4(vec3(texture(uCoverage, vUv).r), 1.0);
}

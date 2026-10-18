// The depth.frag.glsl value for GPUs that cannot render to float targets (R37 fallback): the normalised depth is written as a
// 24-bit integer in the red, green and blue bytes of an ordinary RGBA8 target, so it can be read back and unpacked on the CPU.
// A cleared (white) pixel reads back as 1, the background depth.
in vec3 vWorld;
uniform vec3 uPos;
uniform vec3 uFwd;
uniform float uNear;
uniform float uFar;
void main() {
  float d = clamp((dot(vWorld - uPos, uFwd) - uNear) / (uFar - uNear), 0.0, 1.0);
  uint n = uint(d * 16777215.0 + 0.5);
  gl_FragColor = vec4(float((n >> 16u) & 255u), float((n >> 8u) & 255u), float(n & 255u), 255.0) / 255.0;
}

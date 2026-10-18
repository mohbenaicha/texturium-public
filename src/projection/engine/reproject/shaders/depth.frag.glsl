// Linear depth along the camera's forward axis, normalised to 0-1 between near and far (1 = background after clear).
in vec3 vWorld;
uniform vec3 uPos;
uniform vec3 uFwd;
uniform float uNear;
uniform float uFar;
void main() {
  float d = dot(vWorld - uPos, uFwd);
  gl_FragColor = vec4((d - uNear) / (uFar - uNear), 0.0, 0.0, 1.0);
}

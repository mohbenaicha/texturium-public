out vec3 vWorld;
out vec3 vN;
out vec2 vUv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = mat3(modelMatrix) * normal;
  vUv = uv;
#ifdef BAKE_UV
  // Bake: the mesh flattened into its UV square, so each fragment is one texel of the output.
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
#else
  gl_Position = projectionMatrix * viewMatrix * w;
#endif
}

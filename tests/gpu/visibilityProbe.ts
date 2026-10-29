import {
  Camera,
  Color,
  DoubleSide,
  Mesh,
  NearestFilter,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type BufferGeometry,
  type WebGLRenderer,
} from 'three';
import { createLayerUniforms } from '../../src/projection/engine/reproject/layerUniforms';
import layerProjectionGlsl from '../../src/projection/engine/reproject/shaders/layerProjection.glsl?raw';
import type { CoreResources } from '../../src/projection/engine/reproject/buildCoreResources';

const PROBE_VERTEX = /* glsl */ `
out vec3 vWorld; out vec3 vN;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = mat3(modelMatrix) * normal;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;
// Red where any of the six core layers sees the texel's surface point (same test code as the live blend), alpha 1 on mesh texels.
const PROBE_FRAGMENT = /* glsl */ `
in vec3 vWorld; in vec3 vN;
${layerProjectionGlsl}
void main() {
  vec3 N = normalize(vN);
  bool seen = false;
  for (int i = 0; i < 6; i++) {
    vec2 uv; float cosine; float reach; float visible;
    if (layerSees(i, vWorld, N, uv, cosine, reach, visible)) seen = true;
  }
  gl_FragColor = vec4(seen ? 1.0 : 0.0, 0.0, 0.0, 1.0);
}
`;

// R14, R15: share (percent) of the mesh's UV texels that at least one core layer sees, with no facing cutoff beyond cos > 0.
export function measureTexelVisibility(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  resources: CoreResources,
  useReach: boolean,
  sizePx = 1024,
): number {
  const uniforms = createLayerUniforms(resources);
  uniforms.uCutCos!.value = 0;
  uniforms.uUseReach!.value = useReach ? 1 : 0;
  const material = new ShaderMaterial({ vertexShader: PROBE_VERTEX, fragmentShader: PROBE_FRAGMENT, uniforms, side: DoubleSide });
  const scene = new Scene();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const target = new WebGLRenderTarget(sizePx, sizePx, { depthBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(sizePx * sizePx * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, new Camera());
    renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, pixels);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
  }
  let meshTexels = 0;
  let seenTexels = 0;
  for (let i = 0; i < sizePx * sizePx; i += 1) {
    if (pixels[i * 4 + 3]! < 128) continue;
    meshTexels += 1;
    if (pixels[i * 4]! > 127) seenTexels += 1;
  }
  return meshTexels === 0 ? 0 : (100 * seenTexels) / meshTexels;
}

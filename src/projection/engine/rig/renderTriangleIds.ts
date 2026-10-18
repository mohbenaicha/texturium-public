import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  NearestFilter,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { CandidateCamera, PixelBounds } from './rigTypes';
import { toOrthographicCamera } from './toOrthographicCamera';

const ID_VERTEX_SHADER = /* glsl */ `
flat out float vId;
void main() {
  vId = float(gl_VertexID / 3);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;
const ID_FRAGMENT_SHADER = /* glsl */ `
flat in float vId;
void main() {
  int id = int(vId + 0.5) + 1;
  gl_FragColor = vec4(float(id & 255) / 255.0, float((id >> 8) & 255) / 255.0, float((id >> 16) & 255) / 255.0, 1.0);
}
`;

export interface TriangleIdRender {
  visible: Uint8Array; // 1 for every triangle that owns at least one pixel from this camera
  bounds: PixelBounds | null; // null when nothing is visible
}

// One triangle per three consecutive vertices so gl_VertexID / 3 is the triangle's index-triple number.
function expandToTriangleSoup(source: BufferGeometry): BufferGeometry {
  const position = source.getAttribute('position');
  const index = source.index;
  const cornerCount = index ? index.count : position.count;
  const values = new Float32Array(cornerCount * 3);
  for (let corner = 0; corner < cornerCount; corner += 1) {
    const vertex = index ? index.getX(corner) : corner;
    values[corner * 3] = position.getX(vertex);
    values[corner * 3 + 1] = position.getY(vertex);
    values[corner * 3 + 2] = position.getZ(vertex);
  }
  const soup = new BufferGeometry();
  soup.setAttribute('position', new BufferAttribute(values, 3));
  return soup;
}

// R6: exact per-triangle visibility from each camera (one id per pixel), plus the pixel bounds of the silhouette.
export function renderTriangleIds(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: CandidateCamera[],
  sizePx: number,
  hooks: ProgressHooks = {},
): Result<TriangleIdRender[]> {
  const soup = expandToTriangleSoup(geometry);
  const faceCount = soup.getAttribute('position').count / 3;
  const material = new ShaderMaterial({ vertexShader: ID_VERTEX_SHADER, fragmentShader: ID_FRAGMENT_SHADER, side: DoubleSide });
  const mesh = new Mesh(soup, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const target = new WebGLRenderTarget(sizePx, sizePx, {
    depthBuffer: true,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const pixels = new Uint8Array(sizePx * sizePx * 4);

  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const renders: TriangleIdRender[] = [];
  let aborted = false;
  try {
    renderer.autoClear = false;
    for (let c = 0; c < cameras.length; c += 1) {
      if (hooks.signal?.aborted) {
        aborted = true;
        break;
      }
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, toOrthographicCamera(cameras[c]!));
      renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, pixels);
      renders.push(readVisibleTriangles(pixels, sizePx, faceCount));
      hooks.onProgress?.({ phase: 'Rendering triangle ids', fraction: (c + 1) / cameras.length });
    }
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
    soup.dispose();
  }
  if (aborted) return { ok: false, error: { code: 'aborted', message: 'Camera selection was cancelled.' } };
  return { ok: true, value: renders };
}

function readVisibleTriangles(pixels: Uint8Array, sizePx: number, faceCount: number): TriangleIdRender {
  const visible = new Uint8Array(faceCount);
  const bounds: PixelBounds = { minX: sizePx, minY: sizePx, maxX: -1, maxY: -1 };
  for (let i = 0; i < sizePx * sizePx; i += 1) {
    if (pixels[i * 4 + 3] === 0) continue;
    const id = (pixels[i * 4]! | (pixels[i * 4 + 1]! << 8) | (pixels[i * 4 + 2]! << 16)) - 1;
    if (id >= 0 && id < faceCount) visible[id] = 1;
    const x = i % sizePx;
    const y = (i / sizePx) | 0;
    if (x < bounds.minX) bounds.minX = x;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (y > bounds.maxY) bounds.maxY = y;
  }
  return { visible, bounds: bounds.maxX < 0 ? null : bounds };
}

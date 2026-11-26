import {
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  LineBasicMaterial,
  LinearFilter,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderTarget,
  WireframeGeometry,
  type WebGLRenderer,
} from 'three';
import { chooseGridStep, paintViewMarks } from '../../../viewMarks';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../rig/rigTypes';
import { SNAPSHOT_BACKGROUND, type SnapshotOptions } from './captureTypes';
import { computeDepthRange } from './computeDepthRange';
import { describeMarkedViews } from './describeMarkedViews';
import { toCanvasSize } from './canvasSize';
import type { CanvasSize, TilePlacement } from './layout/layoutTypes';

const MODEL_GREY = 0xb8b8b8;
const WIREFRAME_COLOR = 0x1a1a1a;

// R10: white where the surface is nearest and black where it is farthest, between the two distances in `uNear` and `uFar` (set per tile).
// The render target encodes to sRGB on write, so the ramp is raised to 2.2 first to come out as an even ramp in the picture.
function createDepthMaterial(offset: { polygonOffset: boolean; polygonOffsetFactor: number; polygonOffsetUnits: number }): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uNear: { value: 0 }, uFar: { value: 1 } },
    vertexShader: 'varying float vDepth; void main() { vec4 view = modelViewMatrix * vec4(position, 1.0); vDepth = -view.z; gl_Position = projectionMatrix * view; }',
    fragmentShader:
      'uniform float uNear; uniform float uFar; varying float vDepth; void main() { float ramp = 1.0 - clamp((vDepth - uNear) / max(uFar - uNear, 0.000001), 0.0, 1.0); gl_FragColor = vec4(vec3(pow(ramp, 2.2)), 1.0); }',
    ...offset,
  });
}

// mask-generation R4: the albedo picture as an sRGB map read the way a glTF reads it (v runs down the picture, so no flip); the render target encodes it back.
function createAlbedoTexture(bitmap: ImageBitmap): Texture {
  const texture = new Texture(bitmap as unknown as TexImageSource);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// R10: untextured grey-shaded renders of the model, one per camera, drawn into their atlas tiles on a uniform background.
// With `options.wireframe` the model's triangle edges are drawn over them; with `options.look` the tiles show that scene instead (the wireframe is then ignored):
// `enter` runs before the first tile and its result after the last, also when cancelled.
// Returns top-down RGBA bytes (alpha is always 255).
export function renderGreySnapshots(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: RigCameraRecord[],
  placements: TilePlacement[],
  canvas: number | CanvasSize,
  hooks: ProgressHooks = {},
  options: SnapshotOptions = {},
): Result<Uint8ClampedArray> {
  const { width, height: canvasHeight } = toCanvasSize(canvas);
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  const { look } = options;
  const background = options.background ?? SNAPSHOT_BACKGROUND;
  const drawWireframe = look === undefined && options.wireframe === true;
  const drawDepth = look === undefined && options.depth === true;
  // With the wireframe the surface is pushed back a little, so the lines on it are not eaten by it.
  const offset = { polygonOffset: drawWireframe, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const albedoMap = look === undefined && options.albedo !== undefined ? createAlbedoTexture(options.albedo) : undefined;
  const material = albedoMap ? new MeshBasicMaterial({ map: albedoMap, ...offset }) : drawDepth ? createDepthMaterial(offset) : new MeshLambertMaterial({ color: MODEL_GREY, ...offset });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const light = new DirectionalLight(0xffffff, 2.4);
  const greyScene = new Scene();
  greyScene.add(mesh);
  if (!albedoMap) greyScene.add(light, light.target, new AmbientLight(0xffffff, 0.9)); // the albedo render is unlit: flat colour, nothing to light
  const lines = drawWireframe ? new LineSegments(new WireframeGeometry(geometry), new LineBasicMaterial({ color: WIREFRAME_COLOR })) : undefined;
  if (lines) {
    lines.frustumCulled = false;
    greyScene.add(lines);
  }
  const scene = look?.scene ?? greyScene;
  const target = new WebGLRenderTarget(width, canvasHeight, { depthBuffer: true, generateMipmaps: false, colorSpace: SRGBColorSpace });

  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const bottomUp = new Uint8Array(width * canvasHeight * 4);
  let aborted = false;
  const leaveLook = look?.enter();
  try {
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    target.scissorTest = false;
    target.viewport.set(0, 0, width, canvasHeight);
    // With view marks the background stays transparent, so the painter can tell it from the model.
    if (options.viewMarks) renderer.setClearColor(0x000000, 0);
    else renderer.setClearColor(background, 1);
    renderer.clear();
    target.scissorTest = true;
    for (let position = 0; position < placements.length; position += 1) {
      if (hooks.signal?.aborted) {
        aborted = true;
        break;
      }
      const placement = placements[position]!;
      const record = cameras[placement.cameraIndex]!;
      const { x, y, w, h } = placement.content;
      target.viewport.set(x, canvasHeight - y - h, w, h);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target); // three reads the target's viewport and scissor only when the target is set
      if (material instanceof ShaderMaterial) {
        const { near, far } = computeDepthRange(geometry, record);
        material.uniforms['uNear']!.value = near;
        material.uniforms['uFar']!.value = far;
      } else if (look === undefined) {
        light.position.fromArray(record.position);
        light.target.position.copy(new Vector3().fromArray(record.target));
      }
      renderer.render(scene, orthographicCameraFromRecord(record, placement.window));
      hooks.onProgress?.({ phase: 'Rendering snapshots', fraction: (position + 1) / placements.length });
    }
    if (!aborted) renderer.readRenderTargetPixels(target, 0, 0, width, canvasHeight, bottomUp);
  } finally {
    leaveLook?.();
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
    albedoMap?.dispose();
    if (lines) {
      lines.geometry.dispose();
      (lines.material as LineBasicMaterial).dispose();
    }
  }
  if (aborted) return { ok: false, error: { code: 'aborted', message: 'Capture was cancelled.' } };
  const pixels = flipRows(bottomUp, width, canvasHeight);
  if (options.viewMarks) {
    paintViewMarks(pixels, { width, height: canvasHeight }, describeMarkedViews(cameras, placements), { background, gridStep: chooseGridStep(measureLongestSide(geometry)) });
  }
  return { ok: true, value: pixels };
}

function measureLongestSide(geometry: BufferGeometry): number {
  const positions = geometry.getAttribute('position') as BufferAttribute | undefined;
  if (!positions) return 0;
  const size = new Box3().setFromBufferAttribute(positions).getSize(new Vector3());
  return Math.max(size.x, size.y, size.z);
}

// WebGL reads rows from the bottom; images are stored from the top.
function flipRows(bottomUp: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const rowBytes = width * 4;
  const topDown = new Uint8ClampedArray(bottomUp.length);
  for (let row = 0; row < height; row += 1) {
    topDown.set(bottomUp.subarray((height - 1 - row) * rowBytes, (height - row) * rowBytes), row * rowBytes);
  }
  return topDown;
}

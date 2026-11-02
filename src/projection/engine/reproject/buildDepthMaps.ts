import {
  Color,
  DataArrayTexture,
  DoubleSide,
  FloatType,
  Mesh,
  NearestFilter,
  RGBAFormat,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  type BufferGeometry,
  type WebGLRenderer,
} from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import { releaseDataAfterUpload } from './releaseDataAfterUpload';
import type { RigCameraRecord } from '../rig/rigTypes';
import depthFragmentShader from './shaders/depth.frag.glsl?raw';
import depthVertexShader from './shaders/depth.vert.glsl?raw';
import packedDepthFragmentShader from './shaders/depthPacked.frag.glsl?raw';

// How depth is rendered and read back: straight into a float target, or (GPUs without float render targets, R37) packed
// into the bytes of an RGBA8 target and unpacked on the CPU. Both end as the same R32F texture.
type DepthStorage ='float-target' | 'packed-bytes';
const PACKED_MAX = 16777215; // 24 bits

// The render target that depth is drawn into while the maps are built; freed before the function returns.
const TRANSIENT_TARGET_NAME = 'depth render target (transient)';
const TRANSIENT_DEPTH_NAME = 'depth render buffer (transient)';

interface DepthMaps {
  texture: DataArrayTexture; // R32F, one layer per camera, nearest filtering
  layers: Float32Array[]; // the same values on the CPU, for building the reach maps; the caller drops them afterwards
}

// R14, R37: normalised linear depth of the model from each camera (1 = background), sizePx x sizePx per layer. `storage`
// defaults to the float target when the renderer has EXT_color_buffer_float and to packed bytes otherwise.
export function buildDepthMaps(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: RigCameraRecord[],
  sizePx: number,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
  ledgerName = 'depth maps',
  storage: DepthStorage = renderer.extensions.has('EXT_color_buffer_float') ? 'float-target' : 'packed-bytes',
  skip: readonly boolean[] = [], // custom R22: a layer marked true is not rendered and stays background (a camera with no image)
): Result<DepthMaps> {
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  const packed = storage === 'packed-bytes';
  const material = new ShaderMaterial({
    vertexShader: depthVertexShader,
    fragmentShader: packed ? packedDepthFragmentShader : depthFragmentShader,
    side: DoubleSide,
    uniforms: { uPos: { value: new Vector3() }, uFwd: { value: new Vector3() }, uNear: { value: 0 }, uFar: { value: 1 } },
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const target = new WebGLRenderTarget(sizePx, sizePx, {
    type: packed ? UnsignedByteType : FloatType,
    format: RGBAFormat,
    depthBuffer: true,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });

  ledger.track(TRANSIENT_TARGET_NAME, { width: sizePx, height: sizePx, format: packed ? 'RGBA8' : 'RGBA32F' });
  ledger.track(TRANSIENT_DEPTH_NAME, { width: sizePx, height: sizePx, format: 'D24' });

  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const floatPixels = new Float32Array(packed ? 0 : sizePx * sizePx * 4);
  const bytePixels = new Uint8Array(packed ? sizePx * sizePx * 4 : 0);
  // One block for all layers; `layers` are views into it, so the CPU copies the reach maps read are not a second copy.
  const data = new Float32Array(cameras.length * sizePx * sizePx);
  const layers: Float32Array[] = [];
  let aborted = false;
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xffffff, 1);
    cameras.forEach((record, layer) => {
      if (aborted) return;
      if (hooks.signal?.aborted) {
        aborted = true;
        return;
      }
      if (skip[layer]) {
        layers.push(data.subarray(layer * sizePx * sizePx, (layer + 1) * sizePx * sizePx).fill(1));
        return;
      }
      material.uniforms.uPos!.value = new Vector3().fromArray(record.position);
      material.uniforms.uFwd!.value = new Vector3().fromArray(record.target).sub(new Vector3().fromArray(record.position)).normalize();
      material.uniforms.uNear!.value = record.frustum.near;
      material.uniforms.uFar!.value = record.frustum.far;
      renderer.clear();
      renderer.render(scene, orthographicCameraFromRecord(record));
      const depth = data.subarray(layer * sizePx * sizePx, (layer + 1) * sizePx * sizePx);
      if (packed) {
        renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, bytePixels);
        for (let i = 0; i < depth.length; i += 1) {
          depth[i] = ((bytePixels[i * 4]! << 16) | (bytePixels[i * 4 + 1]! << 8) | bytePixels[i * 4 + 2]!) / PACKED_MAX;
        }
      } else {
        renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, floatPixels);
        for (let i = 0; i < depth.length; i += 1) depth[i] = floatPixels[i * 4]!;
      }
      layers.push(depth);
      hooks.onProgress?.({ phase: 'Rendering depth maps', fraction: (layer + 1) / cameras.length });
    });
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
    ledger.untrack(TRANSIENT_TARGET_NAME);
    ledger.untrack(TRANSIENT_DEPTH_NAME);
  }
  if (aborted) return { ok: false, error: { code: 'aborted', message: 'Entering projection mode was cancelled.' } };

  const texture = new DataArrayTexture(data, sizePx, sizePx, layers.length);
  texture.format = RedFormat;
  texture.type = FloatType;
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  releaseDataAfterUpload(texture);
  texture.needsUpdate = true;
  ledger.track(ledgerName, { width: sizePx, height: sizePx, layers: layers.length, format: 'R32F' });
  return { ok: true, value: { texture, layers } };
}

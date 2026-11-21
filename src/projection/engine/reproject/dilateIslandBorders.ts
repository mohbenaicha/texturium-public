import {
  Color,
  DataTexture,
  Mesh,
  NearestFilter,
  NoBlending,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { FillMode } from '../fill/fillUncoveredTexels';
import dilateFragment from './shaders/dilate.frag.glsl?raw';

const SOURCE_NAME = 'bake dilation source (transient)';
const TARGET_NAME = 'bake dilation target (transient)';
const FULL_SCREEN_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

// R30: one GPU dilation pass over a bake. `color` is RGBA bytes, alpha 255 on filled texels and 0 elsewhere; a texel with
// alpha 0 takes the mean of the filled texels in its 5x5 neighbourhood, so island borders spread two texels outwards.
// Rows keep the order they came in. The source and the ping-pong target are transient and freed before returning.
export function dilateIslandBorders(renderer: WebGLRenderer, color: Uint8ClampedArray, sizePx: number, ledger: AllocationLedger, mode: FillMode = 'average'): Result<Uint8ClampedArray> {
  const source = new DataTexture(new Uint8Array(color.buffer as ArrayBuffer, color.byteOffset, color.length), sizePx, sizePx, RGBAFormat, UnsignedByteType);
  source.colorSpace = NoColorSpace;
  source.minFilter = NearestFilter;
  source.magFilter = NearestFilter;
  source.generateMipmaps = false;
  source.needsUpdate = true;
  const target = new WebGLRenderTarget(sizePx, sizePx, { depthBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
  target.texture.colorSpace = NoColorSpace;
  ledger.track(SOURCE_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });
  ledger.track(TARGET_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });

  const quadGeometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader: dilateFragment,
    uniforms: { uSource: { value: source }, uSize: { value: sizePx }, uPick: { value: mode === 'pick' ? 1 : 0 } },
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
  const quad = new Mesh(quadGeometry, material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);

  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(sizePx * sizePx * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
    renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, pixels);
    return { ok: true, value: new Uint8ClampedArray(pixels.buffer) };
  } catch (error) {
    return { ok: false, error: { code: 'internal', message: 'The bake could not be dilated.', detail: error instanceof Error ? error.message : String(error) } };
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    source.dispose();
    material.dispose();
    quadGeometry.dispose();
    ledger.untrack(SOURCE_NAME);
    ledger.untrack(TARGET_NAME);
  }
}

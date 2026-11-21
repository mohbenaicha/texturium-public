import { Color, Mesh, NearestFilter, OrthographicCamera, RGBAFormat, Scene, SRGBColorSpace, UnsignedByteType, WebGLRenderTarget, type BufferGeometry, type Texture, type WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { EngineError, Result } from '../errors';
import { fillUncoveredTexels, type FillStats } from '../fill/fillUncoveredTexels';
import type { ProgressHooks } from '../hooks';
import { SET_KIND_POLICY, type SetPolicy } from '../session/setPolicy';
import type { CoreResources } from './buildCoreResources';
import { dilateIslandBorders } from './dilateIslandBorders';
import { createLiveBlendMaterial, setLayerValue } from './liveBlendMaterial';

const MIN_BAKE_SIZE_PX =1024;
const MAX_BAKE_SIZE_PX =4096;

// The finished bake: sRGB-encoded RGBA bytes, row 0 is v = 0 (the order a GL readback and a three.js DataTexture use).
export interface BakeResult {
  pixels: Uint8ClampedArray;
  sizePx: number;
  fillStats: FillStats;
}

const COLOUR_NAME = 'bake target (transient)';
const MESH_ALPHA = 127; // alpha above this marks a mesh texel
const REACHED_ALPHA = 204; // the blend pass writes 255 where a view gave the texel weight and 153 on other mesh texels
const OPAQUE = 255;

function failedWith(message: string, error: unknown): Result<never> {
  return { ok: false, error: { code: 'internal', message, detail: error instanceof Error ? error.message : String(error) } satisfies EngineError };
}

// R30, R36: writes the blend into the UV square at sizePx (1K to 4K) with the shader of the live view, fills texels no view
// reached from their surface neighbours (R18), then dilates island borders. `layerValues` are the six layer values in layer
// order; `brush` is the brush maps (R24), none meaning every gain is 1. One blend pass gives both the colour and, in its alpha, which texels were reached. The colour target is freed before
// the dilation pair (source and target) is made, so the transient peak is two RGBA8 images of sizePx x sizePx.
export function bakeTexture(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  auxBase: Texture,
  layerValues: number[],
  sizePx: number,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
  brush?: { texture: Texture },
  policy: Pick<SetPolicy, 'blend' | 'fill'> = SET_KIND_POLICY.albedo, // the set kind's blend and fill (mask-mode R3, R11)
): Result<BakeResult> {
  if (!Number.isInteger(sizePx) || sizePx < MIN_BAKE_SIZE_PX || sizePx > MAX_BAKE_SIZE_PX) {
    return {
      ok: false,
      error: { code: 'atlas-size-unsupported', message: `The bake size must be a whole number from ${MIN_BAKE_SIZE_PX} to ${MAX_BAKE_SIZE_PX}.` },
    };
  }
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  if (hooks.signal?.aborted) return { ok: false, error: { code: 'aborted', message: 'The bake was cancelled.' } };

  const material = createLiveBlendMaterial(core, auxBase, { uvSpace: true, brush, blend: policy.blend });
  material.uniforms.uUnlit!.value = 1;
  layerValues.forEach((value, layer) => setLayerValue(material, layer, value));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);

  const target = new WebGLRenderTarget(sizePx, sizePx, {
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    format: RGBAFormat,
    type: UnsignedByteType,
  });
  target.texture.colorSpace = SRGBColorSpace; // the bake stores sRGB bytes, like the returned image
  ledger.track(COLOUR_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });

  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  const colour = new Uint8ClampedArray(sizePx * sizePx * 4);
  const covered = new Uint8Array(sizePx * sizePx);
  try {
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
    hooks.onProgress?.({ phase: 'Baking', fraction: 0.4 });
    renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, new Uint8Array(colour.buffer));
    for (let t = 0; t < covered.length; t += 1) covered[t] = colour[t * 4 + 3]! > REACHED_ALPHA ? 1 : 0;
  } catch (error) {
    return failedWith('The bake could not be rendered.', error);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderer.autoClear = previousAutoClear;
    target.dispose();
    material.dispose();
    ledger.untrack(COLOUR_NAME);
  }

  const fillStats = fillUncoveredTexels(geometry, sizePx, colour, covered, policy.fill);
  hooks.onProgress?.({ phase: 'Baking', fraction: 0.8 });
  if (hooks.signal?.aborted) return { ok: false, error: { code: 'aborted', message: 'The bake was cancelled.' } };

  // Every mesh texel is now coloured; make them fully opaque so the dilation treats them as filled.
  for (let t = 0; t < covered.length; t += 1) if (colour[t * 4 + 3]! > MESH_ALPHA) colour[t * 4 + 3] = OPAQUE;
  const dilated = dilateIslandBorders(renderer, colour, sizePx, ledger, policy.fill);
  if (!dilated.ok) return dilated;
  hooks.onProgress?.({ phase: 'Baking', fraction: 1 });
  return { ok: true, value: { pixels: dilated.value, sizePx, fillStats } };
}

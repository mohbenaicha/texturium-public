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
  touched: Uint8Array; // sizePx squared: 1 where this bake wrote the texel (engine R56)
}

// Engine R56: `fill` (off by default) fills visible texels no view reaches from their surface; `start` is the image a texel keeps when this bake does not write it
// (RGBA, sizePx squared, read in place); `hiddenTexels` marks texels under hidden triangles only (never written, filled or dilated).
export interface BakeOptions {
  fill?: boolean;
  start?: Uint8ClampedArray;
  hiddenTexels?: Uint8Array | null;
}

const COLOUR_NAME ='bake target (transient)';
const MESH_ALPHA = 127; // alpha above this marks a mesh texel
const REACHED_ALPHA = 204; // the blend pass writes 255 where a view gave the texel weight and 153 on other mesh texels
const OPAQUE = 255;

// The fill statistics of a bake that did not fill: the texels under the mesh, the share a view reached, the rest left as they were.
function statsWithoutFill(colour: Uint8ClampedArray, covered: Uint8Array): FillStats {
  let meshTexels = 0;
  let reached = 0;
  for (let t = 0; t < covered.length; t += 1) {
    if (colour[t * 4 + 3]! <= MESH_ALPHA) continue;
    meshTexels += 1;
    reached += covered[t]!;
  }
  const pct = (count: number): number => (meshTexels > 0 ? (100 * count) / meshTexels : 0);
  return { meshTexels, coveredPct: pct(reached), filledPct: 0, unfilledPct: pct(meshTexels - reached), filledByVertexPct: 0, filledByImagePct: 0, weldedVertices: 0 };
}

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
  options: BakeOptions = {},
): Result<BakeResult> {
  const { fill = false, start, hiddenTexels } = options;
  const texels = sizePx * sizePx;
  if ((start !== undefined && start.length !== texels * 4) || (hiddenTexels != null && hiddenTexels.length !== texels)) {
    return { ok: false, error: { code: 'internal', message: 'The start image or the hidden-texel mask does not match the bake size.' } };
  }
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

  const touched = new Uint8Array(sizePx * sizePx);
  const fillStats = fill ? fillUncoveredTexels(geometry, sizePx, colour, covered, policy.fill, touched) : statsWithoutFill(colour, covered);
  hooks.onProgress?.({ phase: 'Baking', fraction: 0.8 });
  if (hooks.signal?.aborted) return { ok: false, error: { code: 'aborted', message: 'The bake was cancelled.' } };

  // Texels the bake wrote keep their colour; every other texel under the mesh or under a hidden triangle takes the start pixel (opaque black with no start).
  // They are all opaque now, so the dilation below writes only the gutter (texels under no triangle at all).
  const startAt = (t: number): void => {
    if (start === undefined) colour.set([0, 0, 0, OPAQUE], t * 4);
    else colour.set([start[t * 4]!, start[t * 4 + 1]!, start[t * 4 + 2]!, OPAQUE], t * 4);
  };
  for (let t = 0; t < covered.length; t += 1) {
    if (hiddenTexels?.[t] === 1) {
      touched[t] = 0; // a hidden texel is never written, even where the GPU's edge rule let a visible triangle reach it
      startAt(t);
      continue;
    }
    if (covered[t] === 1) touched[t] = 1;
    if (touched[t] === 1) colour[t * 4 + 3] = OPAQUE;
    else if (colour[t * 4 + 3]! > MESH_ALPHA) startAt(t);
  }
  const dilated = dilateIslandBorders(renderer, colour, sizePx, ledger, policy.fill);
  if (!dilated.ok) return dilated;
  const pixels = dilated.value;
  if (start !== undefined) for (let t = 0; t < covered.length; t += 1) if (pixels[t * 4 + 3] === 0) pixels.set([start[t * 4]!, start[t * 4 + 1]!, start[t * 4 + 2]!, start[t * 4 + 3]!], t * 4); // gutter the dilation did not reach
  hooks.onProgress?.({ phase: 'Baking', fraction: 1 });
  return { ok: true, value: { pixels, sizePx, fillStats, touched } };
}

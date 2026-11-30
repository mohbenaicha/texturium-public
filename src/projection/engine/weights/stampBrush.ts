import { Vector3, type WebGLRenderer } from 'three';
import type { RigCameraRecord } from '../rig/rigTypes';
import { computeLateralScaleAtDepth, projectToViewImage, readViewBasis, type ViewBasisSnapshot } from '../rig/viewProjection';
import type { CoreResources } from '../reproject/buildCoreResources';
import { LAYER_PROJECTION_GLSL } from '../reproject/layerProjectionShader';
import { createLayerUniforms } from '../reproject/layerUniforms';
import { computeCutCos, resolveMaxAngleDeg } from '../reproject/maxAngle';
import { BACKGROUND_DEPTH, REACH_CAP_FRACTION, SHARPNESS_EXPONENT } from '../reproject/reprojectParams';
import edgeMultiplierGlsl from '../reproject/shaders/edgeMultiplier.glsl?raw';
import gainWeightGlsl from '../reproject/shaders/gainWeight.glsl?raw';
import { listTilesInRect, MAX_GAIN, MIN_GAIN, type BrushMaps } from './brushMaps';
import { EXCLUSIVE_GAIN_START } from './layerExclusivity';
import { createBrushPassMaterial, renderBrushPass, type PixelRect } from './brushPass';
import brushCopyFragment from './shaders/brushCopy.frag.glsl?raw';
import brushStampFragment from './shaders/brushStamp.frag.glsl?raw';
import { COVERAGE_FLOW, FULL_EXPOSURE } from './strokeCoverage';
import type { TileKey } from './undoStack';

const LAYER_COUNT = 6;
const OPS = { add: 0, remove: 1, restore: 2, equalize: 3, claim: 4, restoreAll: 5 } as const;

// claim and restoreAll are the mask set operations (mask-mode R5): one stamp finishes the job, no strength, softness or build-up.
// claim: the active layer's gain becomes the maximum and every other layer's becomes 0, at every surface point the active layer sees.
// restoreAll: every enabled layer's gain in the disc goes back to 1. Both touch the layers that are not active too.
type BrushOp = keyof typeof OPS;
const isMaskOp = (op: BrushOp): boolean => op === 'claim' || op === 'restoreAll';

// R24, R53: a stamp is a surface point, a radius in world units, hardness (0-1: how much of the radius is full strength), strength,
// exposure (radii of travel the stamp stands for, or hold time counted as travel) and an operation. It acts on every active layer
// that sees the point.
export interface BrushStamp {
  point: [number, number, number];
  radiusWorld: number;
  hardness: number;
  strength: number;
  exposure?: number; // omitted: a full stamp (FULL_EXPOSURE)
  maxAngleDeg?: number; // R59: this stamp's own angle limit, 10 to 90; omitted: none beyond the set's
  op: BrushOp;
}

// bas-relief R9: the image bounds of the sphere's box in the view's axes. The box is cut to the depth range first: nothing
// outside it is drawn, and past the point where the rays meet the projection turns over.
function computeReliefStampBounds(view: ViewBasisSnapshot, point: Vector3, radiusWorld: number): PixelRect {
  const rel = point.clone().sub(view.position);
  const depth = rel.dot(view.forward);
  const halves = [depth - radiusWorld, depth + radiusWorld].map((end) => view.half * computeLateralScaleAtDepth(view, Math.min(view.far, Math.max(view.near, end))));
  const range = (offset: number): [number, number] => {
    const ends = halves.flatMap((half) => [(offset - radiusWorld) / half, (offset + radiusWorld) / half]);
    return [Math.min(...ends), Math.max(...ends)];
  };
  const [x0, x1] = range(rel.dot(view.right));
  const [y0, y1] = range(rel.dot(view.up));
  return { x0, y0, x1, y1 };
}

// The pixels of a layer's image that the stamp sphere can reach (in an orthographic layer it projects to a disc of the same
// radius), one pixel wider on each side and clipped to the image. Null when the sphere is wholly outside the image.
export function computeStampRect(camera: RigCameraRecord, mapSizePx: number, point: [number, number, number], radiusWorld: number): PixelRect | null {
  const view = readViewBasis(camera);
  const centre = new Vector3(...point);
  const toPixel = (image: number): number => image * 0.5 * mapSizePx + mapSizePx / 2;
  let bounds: PixelRect;
  if (view.shrinkPerUnit === 0) {
    const image = projectToViewImage(view, centre);
    const radiusPx = (radiusWorld / (2 * view.half)) * mapSizePx;
    bounds = { x0: toPixel(image.x) - radiusPx, y0: toPixel(image.y) - radiusPx, x1: toPixel(image.x) + radiusPx, y1: toPixel(image.y) + radiusPx };
  } else {
    const image = computeReliefStampBounds(view, centre, radiusWorld);
    bounds = { x0: toPixel(image.x0), y0: toPixel(image.y0), x1: toPixel(image.x1), y1: toPixel(image.y1) };
  }
  const rect = {
    x0: Math.max(0, Math.floor(bounds.x0) - 1),
    y0: Math.max(0, Math.floor(bounds.y0) - 1),
    x1: Math.min(mapSizePx, Math.ceil(bounds.x1) + 1),
    y1: Math.min(mapSizePx, Math.ceil(bounds.y1) + 1),
  };
  return rect.x1 > rect.x0 && rect.y1 > rect.y0 ? rect : null;
}

const finiteOr = (value: number, fallback: number): number => (Number.isFinite(value) ? value : fallback);

// R24, R25, R27, R53: applies one stamp to the brush maps. `activeLayers` and `layerValues` are the six layers' flags and values
// (equalize weighs layers by G * m * beta(b)). Every layer reads the gains from before the stamp: the new gains and the new stroke
// coverage go to a scratch buffer first and are copied in once all layers are done. The coverage buffer lives as long as the scratch,
// that is one stroke. `beforeWrite` gets the tiles about to change, before any of them is written, so an undo stack can keep their
// old contents. Returns those tiles.
export function stampBrush(
  renderer: WebGLRenderer,
  brush: BrushMaps,
  core: CoreResources,
  stamp: BrushStamp,
  activeLayers: boolean[],
  layerValues: number[],
  beforeWrite?: (tiles: TileKey[]) => void,
  enabledLayers: boolean[] = new Array<boolean>(LAYER_COUNT).fill(true),
): TileKey[] {
  const radius = finiteOr(stamp.radiusWorld, 0);
  if (radius <= 0) return [];
  const claimLayer = activeLayers.findIndex(Boolean);
  if (stamp.op === 'claim' && claimLayer < 0) return []; // nothing to claim for
  const touched = isMaskOp(stamp.op) ? enabledLayers : activeLayers; // a claim also writes the layers that are not active
  const rects = core.cameras.map((camera, layer) => (touched[layer] ? computeStampRect(camera, brush.mapSizePx, stamp.point, radius) : null));
  const tiles = rects.flatMap((rect, layer) => (rect ? listTilesInRect(brush.mapSizePx, rect).map(({ tx, ty }) => ({ layer, tx, ty })) : []));
  if (tiles.length === 0) return [];
  beforeWrite?.(tiles);

  const scratch = brush.acquireScratch();
  const coverage = brush.acquireCoverage();
  // The two materials outlive the stamp: a program is linked once per set, and each stamp only sets the uniforms that change.
  const stampMaterial = brush.passMaterial('stamp', () =>
    createBrushPassMaterial(`${LAYER_PROJECTION_GLSL}\n${edgeMultiplierGlsl}\n${gainWeightGlsl}\n${brushStampFragment}`, {
      ...createLayerUniforms(core),
      uBrush: { value: brush.texture },
      uCoverage: { value: coverage.texture },
      uLayer: { value: 0 },
      uActive: { value: new Array<number>(LAYER_COUNT).fill(0) },
      uLayerValue: { value: new Array<number>(LAYER_COUNT).fill(0.5) },
      uRmax: { value: REACH_CAP_FRACTION * core.mapSizePx },
      uSharp: { value: SHARPNESS_EXPONENT },
      uBackground: { value: BACKGROUND_DEPTH },
      uPoint: { value: new Vector3() },
      uRadius: { value: 0 },
      uHardness: { value: 1 },
      uBrushCutCos: { value: 0 },
      uStrength: { value: 0 },
      uExposure: { value: 0 },
      uOp: { value: 0 },
      uClaimLayer: { value: 0 },
      uMinGain: { value: MIN_GAIN },
      uMaxGain: { value: MAX_GAIN },
      uExclusiveGain: { value: EXCLUSIVE_GAIN_START },
      uFlow: { value: COVERAGE_FLOW },
    }),
  );
  const copyMaterial = brush.passMaterial('copy', () => createBrushPassMaterial(brushCopyFragment, { uSource: { value: scratch.texture }, uLayer: { value: 0 }, uChannel: { value: 0 } }));
  const uniforms = stampMaterial.uniforms;
  uniforms.uActive!.value = Array.from({ length: LAYER_COUNT }, (_, i) => (activeLayers[i] ? 1 : 0));
  uniforms.uLayerValue!.value = Array.from({ length: LAYER_COUNT }, (_, i) => layerValues[i] ?? 0.5);
  (uniforms.uPoint!.value as Vector3).set(...stamp.point);
  uniforms.uRadius!.value = radius;
  uniforms.uHardness!.value = Math.min(1, Math.max(0, finiteOr(stamp.hardness, 1)));
  uniforms.uBrushCutCos!.value = computeCutCos(resolveMaxAngleDeg(stamp.maxAngleDeg));
  uniforms.uStrength!.value = Math.min(1, Math.max(0, finiteOr(stamp.strength, 0)));
  uniforms.uExposure!.value = Math.max(0, finiteOr(stamp.exposure ?? FULL_EXPOSURE, 0));
  uniforms.uOp!.value = OPS[stamp.op];
  uniforms.uClaimLayer!.value = Math.max(0, claimLayer);
  uniforms.uCoverage!.value = coverage.texture; // the scratch and coverage buffers are made again after each stroke
  copyMaterial.uniforms.uSource!.value = scratch.texture;
  rects.forEach((rect, layer) => {
    if (!rect) return;
    uniforms.uLayer!.value = layer;
    renderBrushPass(renderer, scratch, layer, rect, stampMaterial);
  });
  rects.forEach((rect, layer) => {
    if (!rect) return;
    copyMaterial.uniforms.uLayer!.value = layer;
    copyMaterial.uniforms.uChannel!.value = 0;
    renderBrushPass(renderer, brush.target, layer, rect, copyMaterial);
    copyMaterial.uniforms.uChannel!.value = 1;
    renderBrushPass(renderer, coverage, layer, rect, copyMaterial);
  });
  return tiles;
}

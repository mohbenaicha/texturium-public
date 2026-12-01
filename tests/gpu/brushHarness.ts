import {
  Camera,
  DataUtils,
  DoubleSide,
  FloatType,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Raycaster,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type BufferGeometry,
} from 'three';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { createViewCamera } from '../../src/projection/engine/rig/viewProjection';
import { bakeTexture } from '../../src/projection/engine/reproject/bakeTexture';
import { buildCoreResources, type CoreResources } from '../../src/projection/engine/reproject/buildCoreResources';
import { createLayerUniforms } from '../../src/projection/engine/reproject/layerUniforms';
import { LAYER_PROJECTION_GLSL } from '../../src/projection/engine/reproject/layerProjectionShader';
import { createLiveBlendMaterial, setLayerValue } from '../../src/projection/engine/reproject/liveBlendMaterial';
import { BRUSH_TILE_PX, createBrushMaps, listTilesInRect, type BrushMaps } from '../../src/projection/engine/weights/brushMaps';
import { addToActiveLayers } from '../../src/projection/engine/weights/layerDrag';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';
import { computeStampRect, stampBrush, type BrushStamp } from '../../src/projection/engine/weights/stampBrush';
import { UndoStack, type TileKey } from '../../src/projection/engine/weights/undoStack';
import { createOccludedSphereModel, createSphereModel } from '../support/sphereModel';
import { createConstantAuxTexture } from './auxBaseHarness';
import { prepareFixture, sha256Hex, snapshotLedger } from './bakeHarness';
import { imageSourceOfBlob } from './imageSourceOfBlob';
import { createSolidTileImage } from './solidTileImage';

const NEUTRAL_HALF = 0x3c00; // 1.0 as a half float
const NEUTRAL_VALUES = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
const ALL_ACTIVE = [true, true, true, true, true, true];

type Point = [number, number, number];

interface SphereSetup {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  core: CoreResources;
  brush: BrushMaps;
  ledger: AllocationLedger;
  dispose(): void;
}

// A unit sphere with the six core layers (each tile one solid colour: `tileColour` for all, or `perLayer` in layer order) and empty brush maps.
export async function prepareSphere(tileColour = [200, 60, 60], occluder = false, perLayer?: number[][]): Promise<SphereSetup | { errorCode: string }> {
  const model = occluder ? createOccludedSphereModel() : createSphereModel();
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
  if (!chosen.ok) return { errorCode: chosen.error.code };
  const captured = await captureAtlas(renderer, model, chosen.value, 2048);
  if (!captured.ok) return { errorCode: captured.error.code };
  const returned = await createSolidTileImage(2048,captured.value.cameras, captured.value.cameras.map((_, layer) => perLayer?.[layer] ?? tileColour));
  const ledger = new AllocationLedger();
  const core = await buildCoreResources(renderer, model.geometry, captured.value.cameras, await imageSourceOfBlob(returned), [captured.value.atlas], ledger);
  if (!core.ok) return { errorCode: core.error.code };
  const brush = createBrushMaps(renderer, core.value.mapSizePx, ledger);
  if (!brush.ok) return { errorCode: brush.error.code };
  return {
    renderer,
    geometry: model.geometry,
    core: core.value,
    brush: brush.value,
    ledger,
    dispose() {
      brush.value.dispose();
      core.value.dispose();
      renderer.dispose();
    },
  };
}

function basisOf(record: RigCameraRecord): { pos: Vector3; right: Vector3; up: Vector3; fwd: Vector3; half: number } {
  const camera = createViewCamera(record);
  const column = (i: number): Vector3 => new Vector3().setFromMatrixColumn(camera.matrixWorld, i).normalize();
  return { pos: camera.position.clone(), right: column(0), up: column(1), fwd: column(2).negate(), half: record.frustum.right };
}

// The gain stored for a world point in one layer's brush map.
function readGain(brush: BrushMaps, record: RigCameraRecord, layer: number, point: Point): number {
  const { pos, right, up, half } = basisOf(record);
  const rel = new Vector3(...point).sub(pos);
  const t = brush.mapSizePx;
  const x = Math.min(t - 1, Math.max(0, Math.floor((rel.dot(right) / half) * 0.5 * t + t / 2)));
  const y = Math.min(t - 1, Math.max(0, Math.floor((rel.dot(up) / half) * 0.5 * t + t / 2)));
  const tile = brush.readTile({ layer, tx: Math.floor(x / BRUSH_TILE_PX), ty: Math.floor(y / BRUSH_TILE_PX) });
  return DataUtils.fromHalfFloat(tile[(y % BRUSH_TILE_PX) * BRUSH_TILE_PX + (x % BRUSH_TILE_PX)]!);
}

// R13: the edge taper (GLSL) that each core layer gives a unit-sphere point, 0 where the layer does not see it.
function readLayerTapers(renderer: WebGLRenderer, core: CoreResources, point: Point): number[] {
  const normal = new Vector3(...point).normalize();
  const material = new ShaderMaterial({
    uniforms: { ...createLayerUniforms(core), uPoint: { value: normal } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform vec3 uPoint;
${LAYER_PROJECTION_GLSL}
void main() {
  vec2 uv;
  float cosine;
  float reach;
  float visible;
  bool sees = layerSees(int(gl_FragCoord.x), uPoint, uPoint, uv, cosine, reach, visible);
  gl_FragColor = vec4(sees ? edgeTaper(reach) * visible : 0.0, 0.0, 0.0, 1.0);
}`,
  });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  const target = new WebGLRenderTarget(core.cameras.length, 1, { type: FloatType, format: RGBAFormat, depthBuffer: false });
  renderer.setRenderTarget(target);
  renderer.render(scene, new Camera());
  const pixels = new Float32Array(core.cameras.length * 4);
  renderer.readRenderTargetPixels(target, 0, 0, core.cameras.length, 1, pixels);
  renderer.setRenderTarget(null);
  target.dispose();
  material.dispose();
  return core.cameras.map((_, layer) => pixels[layer * 4]!);
}

const toStamp = (step: BrushStepRequest): BrushStamp => ({
  point: step.point,
  radiusWorld: step.radius,
  hardness: step.hardness,
  strength: step.strength,
  ...(step.exposure === undefined ? {} : { exposure: step.exposure }),
  op: step.op,
});

export interface BrushStepRequest {
  op: BrushStamp['op'];
  point: Point;
  radius: number;
  hardness: number;
  strength: number;
  exposure?: number; // R53; omitted: a full stamp
  newStroke?: boolean; // the stroke coverage is dropped before this step (R53): the steps before it were a stroke of their own
}

export interface BrushScriptRequest {
  layerValues?: number[];
  active?: boolean[];
  occluder?: boolean; // a disc in front of the sphere hides its front point from the front camera
  steps: BrushStepRequest[];
  probes: { layer: number; point: Point }[];
}

export interface BrushScriptSummary {
  ok: boolean;
  errorCode?: string;
  values?: number[]; // the gain at each probe after all steps
  layerCosines?: number[]; // facing of each core layer towards the first step's point (unit sphere: the point is the normal)
  layerTapers?: number[]; // the R13 edge taper times the R14 visibility share each core layer gives the first step's point, 0 where it does not see it
  changedLayers?: boolean[]; // layers with any tile in a step's rectangle that is no longer all 1
  mapSizePx?: number;
  ledgerAfterStamps?: Record<string, number>;
  ledgerAfterRelease?: Record<string, number>;  ledgerAfterDispose?: Record<string, number>;
}

// R24, R25, R27, R28: runs stamps on a sphere and reads the gain back at the probe points.
export async function brushScript(request: BrushScriptRequest): Promise<BrushScriptSummary> {
  const setup = await prepareSphere(undefined, request.occluder === true);
  if ('errorCode' in setup) return { ok: false, errorCode: setup.errorCode };
  const { renderer, core, brush, ledger } = setup;
  try {
    const active = request.active ?? ALL_ACTIVE;
    const layerValues = request.layerValues ?? NEUTRAL_VALUES;
    for (const step of request.steps) {
      if (step.newStroke) brush.releaseScratch();
      stampBrush(renderer, brush, core, toStamp(step), active, layerValues);
    }

    const first = new Vector3(...(request.steps[0]?.point ?? [0, 0, 1])).normalize();
    const neutralTile = new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(NEUTRAL_HALF);
    const changedLayers = core.cameras.map((record, layer) =>
      request.steps.some((step) => {
        const rect = computeStampRect(record, brush.mapSizePx, step.point, step.radius);
        if (!rect) return false;
        return listTilesInRect(brush.mapSizePx, rect).some(({ tx, ty }) => brush.readTile({ layer, tx, ty }).some((half, i) => half !== neutralTile[i]));
      }),
    );
    const summary: BrushScriptSummary = {
      ok: true,
      values: request.probes.map((probe) => readGain(brush, core.cameras[probe.layer]!, probe.layer, probe.point)),
      layerCosines: core.cameras.map((record) => first.dot(basisOf(record).fwd.negate())),
      layerTapers: readLayerTapers(renderer, core, request.steps[0]?.point ?? [0, 0, 1]),
      changedLayers,
      mapSizePx: brush.mapSizePx,
      ledgerAfterStamps: snapshotLedger(ledger),
    };
    brush.releaseScratch();
    summary.ledgerAfterRelease = snapshotLedger(ledger);
    brush.dispose();
    summary.ledgerAfterDispose = snapshotLedger(ledger);
    return summary;
  } finally {
    core.dispose();
    renderer.dispose();
  }
}

export interface BrushUndoSummary {
  ok: boolean;
  errorCode?: string;
  strokeChangedTiles?: boolean;
  undoSecondExact?: boolean;
  undoFirstExact?: boolean;
  redoFirstExact?: boolean;
  redoSecondExact?: boolean;
  entryTileCount?: number;
  watchedTileCount?: number;
  layerValuesBack?: boolean;
}

// R29: two strokes of several stamps, undone and redone; the watched tiles must match byte for byte at every step.
export async function brushUndoFixture(): Promise<BrushUndoSummary> {
  const setup = await prepareSphere();
  if ('errorCode' in setup) return { ok: false, errorCode: setup.errorCode };
  const { renderer, core, brush } = setup;
  try {
    const stack = new UndoStack(brush);
    const at = (degrees: number): Point => [Math.sin((degrees * Math.PI) / 180), 0, Math.cos((degrees * Math.PI) / 180)];
    const strokeOne: BrushStepRequest[] = [
      { op: 'add', point: at(0), radius: 0.3, hardness: 0.5, strength: 0.6 },
      { op: 'remove', point: at(40), radius: 0.3, hardness: 1, strength: 0.3 },
      { op: 'equalize', point: at(40), radius: 0.3, hardness: 1, strength: 1 },
    ];
    const strokeTwo: BrushStepRequest[] = [{ op: 'add', point: at(10), radius: 0.4, hardness: 1, strength: 0.4 }];
    const watched: TileKey[] = [];
    core.cameras.forEach((record, layer) => {
      for (const step of [...strokeOne, ...strokeTwo]) {
        const rect = computeStampRect(record, brush.mapSizePx, step.point, step.radius);
        if (rect) for (const { tx, ty } of listTilesInRect(brush.mapSizePx, rect)) if (!watched.some((k) => k.layer === layer && k.tx === tx && k.ty === ty)) watched.push({ layer, tx, ty });
      }
    });
    const snapshot = (): Uint16Array[] => watched.map((key) => brush.readTile(key));
    const same = (a: Uint16Array[], b: Uint16Array[]): boolean => a.every((tile, i) => tile.length === b[i]!.length && tile.every((half, j) => half === b[i]![j]));

    const values = createDefaultLayerValues();
    const stroke = (steps: BrushStepRequest[]): void => {
      stack.beginStroke(values);
      for (const step of steps) stampBrush(renderer, brush, core, toStamp(step), ALL_ACTIVE, NEUTRAL_VALUES, (tiles) => stack.captureBefore(tiles));
      stack.endStroke(values);
    };
    const initial = snapshot();
    stroke(strokeOne);
    const afterOne = snapshot();
    const entryTileCount = stack.lastEntryTileCount;
    stroke(strokeTwo);
    const afterTwo = snapshot();

    stack.undo();
    const undoSecondExact = same(snapshot(), afterOne);
    const restored = stack.undo();
    const undoFirstExact = same(snapshot(), initial);
    stack.redo();
    const redoFirstExact = same(snapshot(), afterOne);
    stack.redo();
    const redoSecondExact = same(snapshot(), afterTwo);
    return {
      ok: true,
      strokeChangedTiles: !same(initial, afterOne),
      undoSecondExact,
      undoFirstExact,
      redoFirstExact,
      redoSecondExact,
      entryTileCount,
      watchedTileCount: watched.length,
      layerValuesBack: JSON.stringify(restored) === JSON.stringify(values),
    };
  } finally {
    setup.dispose();
  }
}

export interface BrushBlendSummary {
  ok: boolean;
  errorCode?: string;
  before?: number[];
  erased?: number[];
  halfErased?: number[];
}

// R24: the gain scales a layer's weight. Where only one core layer reaches a point, gain 0 leaves the aux colour and gain 1 the layer colour.
export async function brushBlendFixture(): Promise<BrushBlendSummary> {
  const setup = await prepareSphere([220, 40, 40]);
  if ('errorCode' in setup) return { ok: false, errorCode: setup.errorCode };
  const { renderer, geometry, core, brush } = setup;
  const aux = createConstantAuxTexture([40, 40, 220]);
  const material = createLiveBlendMaterial(core, aux, { brush });
  material.uniforms.uUnlit!.value = 1;
  const camera = new OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 10);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const target = new WebGLRenderTarget(33, 33, { colorSpace: SRGBColorSpace, depthBuffer: true, generateMipmaps: false });
  const centre = (): number[] => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    const pixels = new Uint8Array(33 * 33 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 33, 33, pixels);
    renderer.setRenderTarget(null);
    const i = (16 * 33 + 16) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  try {
    const before = centre();
    stampBrush(renderer, brush, core, { point: [0, 0, 1], radiusWorld: 0.5, hardness: 1, strength: 1, op: 'remove' }, ALL_ACTIVE, NEUTRAL_VALUES);
    const erased = centre();
    brush.releaseScratch(); // the second stamp is a stroke of its own (R53)
    stampBrush(renderer, brush, core, { point: [0, 0, 1], radiusWorld: 0.5, hardness: 1, strength: 0.5, op: 'add' }, ALL_ACTIVE, NEUTRAL_VALUES);
    return { ok: true, before, erased, halfErased: centre() };
  } finally {
    target.dispose();
    material.dispose();
    aux.dispose();
    setup.dispose();
  }
}

export interface PaintedThenRemovedSummary {
  ok: boolean;
  errorCode?: string;
  frontGain?: number; // the Front layer's brush gain at the point after the Add stroke
  frontValue?: number; // the Front layer's value after the Layer-mode Remove drag
  painted?: number[]; // pixel: Front painted, value neutral
  removedUnpainted?: number[]; // pixel: Front removed, no paint
  paintedThenRemoved?: number[]; // pixel: Front painted, then removed
}

// R42, R52: a point that Front and Right both see (45 degrees), red Front, blue Right, green aux. Front is painted to the top with a
// Brush Add stroke and then taken to value 0 with a full Layer-mode Remove drag.
export async function paintedThenRemovedFixture(): Promise<PaintedThenRemovedSummary> {
  const red = [220, 40, 40];
  const setup = await prepareSphere(red, false, [red, [40, 40, 220], red, red, red, red]);
  if ('errorCode' in setup) return { ok: false, errorCode: setup.errorCode };
  const { renderer, geometry, core, brush } = setup;
  const frontOnly = [true, false, false, false, false, false];
  const point: Point = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const aux = createConstantAuxTexture([40, 220, 40]);
  const material = createLiveBlendMaterial(core, aux, { brush });
  material.uniforms.uUnlit!.value = 1;
  const camera = new OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 10);
  camera.position.set(point[0] * 5, 0, point[2] * 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const target = new WebGLRenderTarget(33, 33, { colorSpace: SRGBColorSpace, depthBuffer: true, generateMipmaps: false });
  const centre = (): number[] => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    const pixels = new Uint8Array(33 * 33 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 33, 33, pixels);
    renderer.setRenderTarget(null);
    const i = (16 * 33 + 16) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  try {
    const neutral = createDefaultLayerValues();
    const removed = addToActiveLayers(neutral, frontOnly, -1);
    const frontValue = removed.v[0]!;
    setLayerValue(material, 0, frontValue);
    const removedUnpainted = centre();
    setLayerValue(material, 0, neutral.v[0]!);
    stampBrush(renderer, brush, core, { point, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' }, frontOnly, neutral.v);
    brush.releaseScratch();
    const painted = centre();
    setLayerValue(material, 0, frontValue);
    return { ok: true, frontGain: readGain(brush, core.cameras[0]!, 0, point), frontValue, removedUnpainted, painted, paintedThenRemoved: centre() };
  } finally {
    target.dispose();
    material.dispose();
    aux.dispose();
    setup.dispose();
  }
}

export interface BrushBakeSummary {
  ok: boolean;
  errorCode?: string;
  hashDefault?: string;
  hashFreshBrush?: string;
  hashPainted?: string;
  hashAfterOtherLayerReset?: string;
  hashAfterLayerReset?: string;
  hashAfterGlobalReset?: string;
  coveredDefault?: number;
  coveredPainted?: number;
  gainsAtHit?: number[]; // the gain at each stamp point right after it was stamped
}

// R26, R27: bakes a model with and without brush strokes, then resets the brush by layer and globally.
export async function brushBakeFixture(fileName: string, sizePx: number): Promise<BrushBakeSummary> {
  const prepared = await prepareFixture(fileName, 8);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry, core, aux, ledger } = prepared;
  const brush = createBrushMaps(renderer, core.mapSizePx, ledger);
  if (!brush.ok) return { ok: false, errorCode: brush.error.code };
  try {
    const bake = (withBrush: boolean) => bakeTexture(renderer, geometry, core, aux.target.texture, NEUTRAL_VALUES, sizePx, ledger, {}, withBrush ? brush.value : undefined, undefined, { fill: true });
    // Surface points the layer's camera sees: rays parallel to its view direction, from the image centre outwards.
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
    const hits = (layer: number): Point[] => {
      const { pos, right, up, fwd, half } = basisOf(core.cameras[layer]!);
      const points: Point[] = [];
      for (const offset of [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1], [0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]] as const) {
        const origin = pos.clone().addScaledVector(right, offset[0] * half).addScaledVector(up, offset[1] * half);
        const found = new Raycaster(origin, fwd, 0, 1e6).intersectObject(mesh)[0];
        if (found) points.push([found.point.x, found.point.y, found.point.z]);
      }
      return points;
    };
    geometry.computeBoundingSphere();
    const radius = geometry.boundingSphere!.radius * 0.6; // wide enough to reach texels that other layers or the aux base also cover
    const gainsAtHit: number[] = [];
    // Stamps at the first of the layer's surface points that the layer accepts (a point on a depth edge is not seen by the layer).
    const paint = (layer: number): void => {
      for (const point of hits(layer)) {
        stampBrush(renderer, brush.value, core, { point, radiusWorld: radius, hardness: 1, strength: 0.5, op: 'remove' }, ALL_ACTIVE.map((_, i) => i === layer), NEUTRAL_VALUES);
        const gain = readGain(brush.value, core.cameras[layer]!, layer, point);
        brush.value.releaseScratch(); // every paint is a stroke of its own (R53)
        if (gain < 1) {
          gainsAtHit.push(gain);
          return;
        }
      }
      gainsAtHit.push(1);
    };
    const plain = bake(false);
    const fresh = bake(true);
    paint(0);
    paint(1);
    const painted = bake(true);
    brush.value.clearLayer(1);
    const afterOther = bake(true);
    brush.value.clearLayer(0);
    const afterLayer = bake(true);
    paint(0);
    brush.value.clearAll();
    const afterGlobal = bake(true);
    if (!plain.ok || !fresh.ok || !painted.ok || !afterOther.ok || !afterLayer.ok || !afterGlobal.ok) return { ok: false, errorCode: 'internal' };
    return {
      ok: true,
      hashDefault: await sha256Hex(plain.value.pixels),
      hashFreshBrush: await sha256Hex(fresh.value.pixels),
      hashPainted: await sha256Hex(painted.value.pixels),
      hashAfterOtherLayerReset: await sha256Hex(afterOther.value.pixels),
      hashAfterLayerReset: await sha256Hex(afterLayer.value.pixels),
      hashAfterGlobalReset: await sha256Hex(afterGlobal.value.pixels),
      coveredDefault: plain.value.fillStats.coveredPct,
      coveredPainted: painted.value.fillStats.coveredPct,
      gainsAtHit,
    };
  } finally {
    brush.value.dispose();
    prepared.dispose();
  }
}

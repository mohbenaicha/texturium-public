import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, WebGLRenderer } from 'three';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { ensureUvs } from '../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { orthographicCameraFromRecord } from '../../src/projection/engine/rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { ProjectionSession } from '../../src/projection/engine/ProjectionSession';
import type { BrushTileRecord, ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues, createHunyuanPreset } from '../../src/projection/engine/weights/layerValues';
import type { LayerValues } from '../../src/projection/engine/weights/layerValues';
import { createSphereModel } from '../support/sphereModel';
import { sha256Hex } from './bakeHarness';
import { createSolidTileImage } from './solidTileImage';

const ATLAS_PX = 2048;
const BAKE_PX = 1024;
const PALETTE = [[220, 60, 60], [60, 200, 70], [60, 80, 220], [230, 210, 50], [200, 70, 200], [60, 210, 210]];
const NEUTRAL_HALF = 0x3c00;
const FRONT: [number, number, number] = [0, 0, 1];
const AT_45: [number, number, number] = [Math.SQRT1_2, 0, Math.SQRT1_2];
const ALL = [0, 1, 2, 3, 4, 5];

interface SessionInputs {
  renderer: WebGLRenderer;
  model: LoadedModel;
  set: ProjectionSetRecord;
  bitmap: ImageBitmap;
  open(brushTiles?: BrushTileRecord[]): ReturnType<typeof createSession>;
  close(): void;
}

// A sphere, or a validation fixture, with the six core layers (one solid colour each) and auxCount aux views, ready for createSession.
export async function prepareInputs(fileName?: string, auxCount = 0, atlasPx = ATLAS_PX): Promise<SessionInputs | { errorCode: string }> {
  let model: LoadedModel = createSphereModel();
  if (fileName) {
    const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
    if (!loaded.ok) return { errorCode: loaded.error.code };
    model = loaded.value;
    if (model.meshRecord.uvSource === 'none') {
      const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
      if (!unwrapped.ok) return { errorCode: unwrapped.error.code };
      model = unwrapped.value;
    }
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: auxCount, maxAux: 30, extraCandidates: false });
  if (!chosen.ok) return { errorCode: chosen.error.code };
  const captured = await captureAtlas(renderer, model, chosen.value, atlasPx);
  if (!captured.ok) return { errorCode: captured.error.code };
  const bitmap = await createImageBitmap(await createSolidTileImage(atlasPx, captured.value.cameras, captured.value.cameras.map((_, i) => PALETTE[i] ?? [128, 128, 128])));
  const set: ProjectionSetRecord = { id: 'set-1', atlases: [captured.value.atlas], cameras: captured.value.cameras, layerValues: createDefaultLayerValues() };
  return {
    renderer,
    model,
    set,
    bitmap,
    open: (brushTiles = []) => createSession(renderer, model, set, bitmap, brushTiles, {}),
    close() {
      bitmap.close();
      renderer.dispose();
    },
  };
}

async function bakeHash(session: ProjectionSession): Promise<string> {
  const baked = await session.bake({ sizePx: BAKE_PX });
  if (!baked.ok) return `error:${baked.error.code}`;
  return sha256Hex(baked.value.pixels);
}

function activateAll(session: ProjectionSession): void {
  ALL.forEach((layer) => session.setLayerActive(layer, true));
}

export function paintStroke(session: ProjectionSession, point: [number, number, number], op: 'add' | 'remove', radiusWorld = 0.3, strength = 0.8): void {
  session.beginStroke();
  session.stamp({ point, radiusWorld, hardness: 1, strength, op });
  session.endStroke();
}

// The first surface point on the line through a layer camera's centre (a point that layer sees head on). With a second camera,
// the line runs between the two cameras (a point both layers see, so changing its weights changes the blend).
export function findSurfacePoint(model: LoadedModel, camera: RigCameraRecord, other?: RigCameraRecord): [number, number, number] {
  const views = [camera, ...(other ? [other] : [])].map((record) => orthographicCameraFromRecord(record));
  const origin = views.reduce((sum, view) => sum.add(view.position), new Vector3()).divideScalar(views.length);
  const direction = views.reduce((sum, view) => sum.add(new Vector3().setFromMatrixColumn(view.matrixWorld, 2).normalize().negate()), new Vector3()).normalize();
  const mesh = new Mesh(model.geometry, new MeshBasicMaterial({ side: DoubleSide }));
  const hit = new Raycaster(origin, direction).intersectObject(mesh)[0];
  const point = hit ? hit.point : model.bounds.center;
  return [point.x, point.y, point.z];
}

const isNeutralTile = (tile: BrushTileRecord): boolean => tile.halfFloats.every((half) => half === NEUTRAL_HALF);

export interface LifecycleSummary {
  firstOk: boolean;
  secondCode?: string;
  thirdOk: boolean;
  afterDisposeCode?: string;
  doubleDisposeOk: boolean;
  phaseWhileLive: string;
  phaseAfterDispose: string;
  steadyMemoryMiB: number;
  memoryAfterDisposeMiB?: number;
  errorCode?: string;
}

export interface MemorySummary {
  errorCode?: string;
  steadyMiB: number;
  phase: string;
}

// R35: the steady resident memory of a session on one of the validation models at a 2K atlas, with four aux views.
export async function sessionMemoryFixture(fileName: string): Promise<MemorySummary> {
  const inputs = await prepareInputs(fileName, 4);
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode, steadyMiB: 0, phase: '' };
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code, steadyMiB: 0, phase: '' };
  const snapshot = opened.value.getSnapshot();
  opened.value.dispose();
  inputs.close();
  return { steadyMiB: snapshot.memoryMiB, phase: snapshot.phase };
}

// R34, R35: one session at a time, calls after dispose, memory at a 2K atlas.
export async function sessionLifecycleFixture(): Promise<LifecycleSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode, firstOk: false, thirdOk: false, doubleDisposeOk: false, phaseWhileLive: '', phaseAfterDispose: '', steadyMemoryMiB: 0 };
  const first = await inputs.open();
  const second = await inputs.open();
  const summary: LifecycleSummary = { firstOk: first.ok, thirdOk: false, doubleDisposeOk: false, phaseWhileLive: '', phaseAfterDispose: '', steadyMemoryMiB: 0 };
  if (!second.ok) summary.secondCode = second.error.code;
  if (first.ok) {
    summary.phaseWhileLive = first.value.getSnapshot().phase;
    summary.steadyMemoryMiB = first.value.getSnapshot().memoryMiB;
    first.value.dispose();
    summary.doubleDisposeOk = (() => {
      try {
        first.value.dispose();
        return true;
      } catch {
        return false;
      }
    })();
    const afterDispose = first.value.setLayerActive(0, true);
    if (!afterDispose.ok) summary.afterDisposeCode = afterDispose.error.code;
    summary.phaseAfterDispose = first.value.getSnapshot().phase;
    summary.memoryAfterDisposeMiB = first.value.getSnapshot().memoryMiB;
  }
  const third = await inputs.open();
  summary.thirdOk = third.ok;
  if (third.ok) third.value.dispose();
  inputs.close();
  return summary;
}

export interface EditSummary {
  errorCode?: string;
  steadyMiB: number;
  inStrokeMiB: number;
  afterStrokeMiB: number;
  afterImplicitStampMiB: number;
  canUndoAfterStroke: boolean;
  canUndoAfterImplicit: boolean;
  afterUndo: { canUndo: boolean; canRedo: boolean };
  afterRedo: { canUndo: boolean; canRedo: boolean };
  hashPainted: string;
  hashUndone: string;
  hashRedone: string;
  valuesAfterDrag: number[];
  valuesAfterReset: number[];
  hashAfterResetAll: string;
  hashDefault: string;
  afterBakeMiB: number;
  debugOnMiB: number;
  debugOnFlag: boolean;
  debugMaterialIsOwn: boolean;
  afterDebugMiB: number;
  afterDebugFlag: boolean;
}

// R24, R29, R35: scratch released at the end of a stroke, undo and redo through the session, reset as one undo entry.
export async function sessionEditFixture(): Promise<EditSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as EditSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as EditSummary;
  const session = opened.value;
  activateAll(session);
  const hashDefault = await bakeHash(session);
  const steadyMiB = session.getSnapshot().memoryMiB;

  session.beginStroke();
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'remove' });
  const inStrokeMiB = session.getSnapshot().memoryMiB;
  session.endStroke();
  const afterStroke = session.getSnapshot();
  const hashPainted = await bakeHash(session);

  session.undo();
  const afterUndo = session.getSnapshot();
  const hashUndone = await bakeHash(session);
  session.redo();
  const afterRedo = session.getSnapshot();
  const hashRedone = await bakeHash(session);

  session.stamp({ point: AT_45, radiusWorld: 0.2, hardness: 1, strength: 1, op: 'add' }); // implicit one-stamp stroke
  const afterImplicit = session.getSnapshot();

  session.applyLayerDrag({ op: 'add-remove', amount: 0.3 });
  const valuesAfterDrag = [...session.getSnapshot().layerValues.v];
  session.resetLayer(0);
  const valuesAfterReset = [...session.getSnapshot().layerValues.v];
  session.resetAll();
  const hashAfterResetAll = await bakeHash(session);
  const afterBakeMiB = session.getSnapshot().memoryMiB;
  session.setDebugProjection(true);
  const debugOn = session.getSnapshot();
  const debugMaterialIsOwn = session.displayMaterial !== session.liveBlendMaterial;
  session.setDebugProjection(false);
  const afterDebug = session.getSnapshot();

  session.dispose();
  inputs.close();
  return {
    steadyMiB,
    inStrokeMiB,
    afterStrokeMiB: afterStroke.memoryMiB,
    afterImplicitStampMiB: afterImplicit.memoryMiB,
    canUndoAfterStroke: afterStroke.canUndo,
    canUndoAfterImplicit: afterImplicit.canUndo,
    afterUndo: { canUndo: afterUndo.canUndo, canRedo: afterUndo.canRedo },
    afterRedo: { canUndo: afterRedo.canUndo, canRedo: afterRedo.canRedo },
    hashPainted,
    hashUndone,
    hashRedone,
    valuesAfterDrag,
    valuesAfterReset,
    hashAfterResetAll,
    hashDefault,
    afterBakeMiB,
    debugOnMiB: debugOn.memoryMiB,
    debugOnFlag: debugOn.debugOn,
    debugMaterialIsOwn,
    afterDebugMiB: afterDebug.memoryMiB,
    afterDebugFlag: afterDebug.debugOn,
  };
}

export interface ResetUndoSummary {
  errorCode?: string;
  valuesEdited: number[];
  hashEdited: string;
  valuesAfterResetAllUndo: number[];
  hashAfterResetAllUndo: string;
  canRedoAfterResetAllUndo: boolean;
  valuesAfterResetLayerUndo: number[];
  hashAfterResetLayerUndo: string;
}

// R27, R29: a reset (one layer, or all) is one undo entry; one undo brings back the values and the painted brush.
export async function sessionResetUndoFixture(): Promise<ResetUndoSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as ResetUndoSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as ResetUndoSummary;
  const session = opened.value;
  activateAll(session);
  paintStroke(session, FRONT, 'remove');
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.3 });
  session.endStroke();
  const valuesEdited = [...session.getSnapshot().layerValues.v];
  const hashEdited = await bakeHash(session);

  session.resetAll();
  session.undo();
  const afterResetAllUndo = session.getSnapshot();
  const hashAfterResetAllUndo = await bakeHash(session);

  session.resetLayer(0);
  session.undo();
  const valuesAfterResetLayerUndo = [...session.getSnapshot().layerValues.v];
  const hashAfterResetLayerUndo = await bakeHash(session);
  session.dispose();
  inputs.close();
  return {
    valuesEdited,
    hashEdited,
    valuesAfterResetAllUndo: [...afterResetAllUndo.layerValues.v],
    hashAfterResetAllUndo,
    canRedoAfterResetAllUndo: afterResetAllUndo.canRedo,
    valuesAfterResetLayerUndo,
    hashAfterResetLayerUndo,
  };
}

export interface RobustnessSummary {
  errorCode?: string;
  resetLayerAfterDisposeCode?: string;
  phaseDuringBake: string;
  phaseAfterBake: string;
  disposeDuringBakeCode?: string;
  disposeDuringBakeOk: boolean;
  failedStampCode?: string;
  steadyMiB: number;
  afterFailedStampMiB: number;
  stampAfterFailureOk: boolean;
}

// Session edge cases: calls after dispose, the bake phase, dispose during a bake, a stamp that fails halfway.
export async function sessionRobustnessFixture(): Promise<RobustnessSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as RobustnessSummary;
  const summary = { phaseDuringBake: '', phaseAfterBake: '', disposeDuringBakeOk: false, steadyMiB: 0, afterFailedStampMiB: 0, stampAfterFailureOk: false } as RobustnessSummary;

  const first = await inputs.open();
  if (!first.ok) return { errorCode: first.error.code } as RobustnessSummary;
  first.value.dispose();
  const afterDispose = first.value.resetLayer(-1);
  if (!afterDispose.ok) summary.resetLayerAfterDisposeCode = afterDispose.error.code;

  const second = await inputs.open();
  if (!second.ok) return { errorCode: second.error.code } as RobustnessSummary;
  const baking = second.value.bake({ sizePx: BAKE_PX });
  summary.phaseDuringBake = second.value.getSnapshot().phase;
  await baking;
  summary.phaseAfterBake = second.value.getSnapshot().phase;
  second.value.on('progress', () => second.value.dispose());
  const disposed = await second.value.bake({ sizePx: BAKE_PX });
  summary.disposeDuringBakeOk = disposed.ok;
  if (!disposed.ok) summary.disposeDuringBakeCode = disposed.error.code;
  second.value.dispose();

  const third = await inputs.open();
  if (!third.ok) return { errorCode: third.error.code } as RobustnessSummary;
  const session = third.value;
  activateAll(session);
  summary.steadyMiB = session.getSnapshot().memoryMiB;
  const render = inputs.renderer.render.bind(inputs.renderer);
  inputs.renderer.render = () => {
    inputs.renderer.render = render; // fail once, in the middle of the stamp, after its scratch buffer exists
    throw new Error('render failed');
  };
  const failed = session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'remove' });
  inputs.renderer.render = render;
  if (!failed.ok) summary.failedStampCode = failed.error.code;
  summary.afterFailedStampMiB = session.getSnapshot().memoryMiB;
  summary.stampAfterFailureOk = session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'remove' }).ok;
  session.dispose();
  inputs.close();
  return summary;
}

export interface StrokeRollbackSummary {
  errorCode?: string;
  hashFresh: string;
  hashBase: string;
  valuesBase: number[];
  valuesMidStroke: number[];
  failedStampCode?: string | undefined;
  hashAfterFailedStamp: string;
  valuesAfterFailedStamp: number[];
  changedTilesAfterFailedStamp: number;
  failedEndCode?: string | undefined;
  hashAfterFailedEnd: string;
  valuesAfterFailedEnd: number[];
  changedTilesAfterFailedEnd: number;
  // The end fails in the undo entry's own readback, after the mirror was already updated.
  failedLateEndCode?: string | undefined;
  hashAfterFailedLateEnd: string;
  valuesAfterFailedLateEnd: number[];
  changedTilesAfterFailedLateEnd: number;
  // A tile cannot be written back during the rollback: the session goes to rebuilding and rebuild() makes it right.
  failedRestoreCode?: string | undefined;
  phaseAfterFailedRestore: string;
  errorCodesAfterFailedRestore: string[];
  rebuildOk: boolean;
  hashAfterRebuild: string;
  valuesAfterRebuild: number[];
  changedTilesAfterRebuild: number;
  hashAfterUndo: string;
  canUndoAfterUndo: boolean;
}

type FailableCall = 'render' | 'readRenderTargetPixels';

// Fails the renderer method's calls whose numbers (0 = the next call) are listed; `restore` puts the real method back.
function failCalls(renderer: WebGLRenderer, method: FailableCall, numbers: number[]): () => void {
  const slot = renderer as unknown as Record<string, unknown>;
  const original = renderer[method].bind(renderer) as (...args: unknown[]) => unknown;
  let calls = 0;
  slot[method] = (...args: unknown[]) => {
    const number = calls;
    calls += 1;
    if (numbers.includes(number)) throw new Error(`${method} failed`);
    return original(...args);
  };
  return () => {
    slot[method] = original;
  };
}

// How many times the renderer method is called while `run` runs.
function countCalls(renderer: WebGLRenderer, method: FailableCall, run: () => void): number {
  const slot = renderer as unknown as Record<string, unknown>;
  const original = renderer[method].bind(renderer) as (...args: unknown[]) => unknown;
  let calls = 0;
  slot[method] = (...args: unknown[]) => {
    calls += 1;
    return original(...args);
  };
  try {
    run();
  } finally {
    slot[method] = original;
  }
  return calls;
}

// R29: a stroke whose edit or end fails is rolled back: maps (bake), layer values and the CPU copy equal what they were before the
// stroke, and no undo entry is made (one undo then undoes the earlier stroke).
export async function sessionStrokeRollbackFixture(): Promise<StrokeRollbackSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as StrokeRollbackSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as StrokeRollbackSummary;
  const session = opened.value;
  activateAll(session);
  const hashFresh = await bakeHash(session);
  session.beginStroke();
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'remove' });
  // Ending a stroke reads each touched tile twice: once into the CPU copy, once for the undo entry.
  const endReads = countCalls(inputs.renderer, 'readRenderTargetPixels', () => void session.endStroke());
  const hashBase = await bakeHash(session);
  const valuesBase = [...session.getSnapshot().layerValues.v];
  session.exportState(); // the painted tiles are the baseline: a rolled-back stroke must leave no tile changed
  const changedTiles = (): number => {
    const exported = session.exportState();
    return exported.ok ? exported.value.changedBrushTiles.length : -1;
  };

  // A stamp fails in the middle of a stroke that already stamped and dragged a layer.
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.25 });
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  const valuesMidStroke = [...session.getSnapshot().layerValues.v];
  const restoreRender = failCalls(inputs.renderer, 'render', [0]);
  const failedStamp = session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  restoreRender();
  const hashAfterFailedStamp = await bakeHash(session);
  const valuesAfterFailedStamp = [...session.getSnapshot().layerValues.v];
  const changedTilesAfterFailedStamp = changedTiles();

  // The end of a stroke fails while the touched tiles are read back.
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.25 });
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  const restoreRead = failCalls(inputs.renderer, 'readRenderTargetPixels', [0]);
  const failedEnd = session.endStroke();
  restoreRead();
  const hashAfterFailedEnd = await bakeHash(session);
  const valuesAfterFailedEnd = [...session.getSnapshot().layerValues.v];
  const changedTilesAfterFailedEnd = changedTiles();

  // The end fails later, in the undo entry's readback, when the CPU copy already holds the stroke.
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.25 });
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  const restoreLateRead = failCalls(inputs.renderer, 'readRenderTargetPixels', [endReads / 2]);
  const failedLateEnd = session.endStroke();
  restoreLateRead();
  const hashAfterFailedLateEnd = await bakeHash(session);
  const valuesAfterFailedLateEnd = [...session.getSnapshot().layerValues.v];
  const changedTilesAfterFailedLateEnd = changedTiles();

  // A stamp fails and then one tile cannot be written back (render calls 0 and 1): the session asks for a rebuild.
  const errorCodes: string[] = [];
  session.on('error', (error) => errorCodes.push(error.code));
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.25 });
  session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  const restoreWrites = failCalls(inputs.renderer, 'render', [0, 1]);
  const failedRestore = session.stamp({ point: FRONT, radiusWorld: 0.4, hardness: 1, strength: 1, op: 'add' });
  restoreWrites();
  const phaseAfterFailedRestore = session.getSnapshot().phase;
  const rebuilt = await session.rebuild();
  const hashAfterRebuild = await bakeHash(session);
  const valuesAfterRebuild = [...session.getSnapshot().layerValues.v];
  const changedTilesAfterRebuild = changedTiles();

  session.undo();
  const hashAfterUndo = await bakeHash(session);
  const canUndoAfterUndo = session.getSnapshot().canUndo;
  session.dispose();
  inputs.close();
  return {
    hashFresh,
    hashBase,
    valuesBase,
    valuesMidStroke,
    failedStampCode: failedStamp.ok ? undefined : failedStamp.error.code,
    hashAfterFailedStamp,
    valuesAfterFailedStamp,
    changedTilesAfterFailedStamp,
    failedEndCode: failedEnd.ok ? undefined : failedEnd.error.code,
    hashAfterFailedEnd,
    valuesAfterFailedEnd,
    changedTilesAfterFailedEnd,
    failedLateEndCode: failedLateEnd.ok ? undefined : failedLateEnd.error.code,
    hashAfterFailedLateEnd,
    valuesAfterFailedLateEnd,
    changedTilesAfterFailedLateEnd,
    failedRestoreCode: failedRestore.ok ? undefined : failedRestore.error.code,
    phaseAfterFailedRestore,
    errorCodesAfterFailedRestore: errorCodes,
    rebuildOk: rebuilt.ok,
    hashAfterRebuild,
    valuesAfterRebuild,
    changedTilesAfterRebuild,
    hashAfterUndo,
    canUndoAfterUndo,
  };
}

export interface ContextLossSummary {
  errorCode?: string;
  phaseDuringLoss: string;
  editCodeDuringLoss?: string;
  bakeCodeDuringLoss?: string;
  phaseAfterRebuild: string;
  rebuildOk: boolean;
  secondRebuildOk: boolean;
  hashFirstEdit: string;
  hashSecondEdit: string;
  hashAfterRebuild: string;
  hashAfterUndo: string;
  canUndoAfterRebuild: boolean;
  valuesAfterRebuild: number[];
  exportedTilesAfterRebuild: number;
}

// R38: context loss in the middle of a session (with edits the store has not seen) and rebuild; the bake must not change.
export async function sessionContextLossFixture(fileName?: string): Promise<ContextLossSummary> {
  const inputs = await prepareInputs(fileName, fileName ? 4 : 0);
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as ContextLossSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as ContextLossSummary;
  const session = opened.value;
  activateAll(session);

  const radius = 0.15 * inputs.model.bounds.radius;
  paintStroke(session, findSurfacePoint(inputs.model, inputs.set.cameras[0]!), 'remove', radius);
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: -0.2 });
  session.endStroke();
  const hashFirstEdit = await bakeHash(session);
  session.exportState(); // the store has everything up to here
  // not exported. The sphere has a point both layers see; on a real model a full-strength remove under camera 1 is what changes the bake.
  if (fileName) paintStroke(session, findSurfacePoint(inputs.model, inputs.set.cameras[1]!), 'remove', radius, 1);
  else paintStroke(session, findSurfacePoint(inputs.model, inputs.set.cameras[0]!, inputs.set.cameras[1]!), 'add', radius);
  const hashSecondEdit = await bakeHash(session);

  const canvas = inputs.renderer.domElement;
  const lost = new Promise<void>((resolve) => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }));
  const restored = new Promise<void>((resolve) => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }));
  const extension = inputs.renderer.getContext().getExtension('WEBGL_lose_context')!;
  extension.loseContext();
  await lost;
  await new Promise<void>((resolve) => setTimeout(resolve, 0)); // let the lost event finish dispatching: the browser allows a restore only after that
  const phaseDuringLoss = session.getSnapshot().phase;
  const edit = session.setLayerActive(0, false);
  const bake = await session.bake({ sizePx: BAKE_PX });
  extension.restoreContext();
  await restored;
  const [rebuilt, secondRebuild] = await Promise.all([session.rebuild(), session.rebuild()]); // a second call while the first runs must not corrupt it

  const hashAfterRebuild = await bakeHash(session);
  const snapshotAfterRebuild = session.getSnapshot();
  const exported = session.exportState();
  session.undo(); // undoes the unexported stroke, so the bake must go back to the first edit
  const hashAfterUndo = await bakeHash(session);

  const summary: ContextLossSummary = {
    phaseDuringLoss,
    phaseAfterRebuild: snapshotAfterRebuild.phase,
    rebuildOk: rebuilt.ok,
    secondRebuildOk: secondRebuild.ok,
    hashFirstEdit,
    hashSecondEdit,
    hashAfterRebuild,
    hashAfterUndo,
    canUndoAfterRebuild: snapshotAfterRebuild.canUndo,
    valuesAfterRebuild: [...snapshotAfterRebuild.layerValues.v],
    exportedTilesAfterRebuild: exported.ok ? exported.value.changedBrushTiles.length : -1,
  };
  if (!edit.ok) summary.editCodeDuringLoss = edit.error.code;
  if (!bake.ok) summary.bakeCodeDuringLoss = bake.error.code;
  session.dispose();
  inputs.close();
  return summary;
}

export interface CacheSummary {
  errorCode?: string;
  bitmapDecodesDuringCreate: number;
  firstMaskDrawCalls: number;
  secondMaskDrawCalls: number;
  equalizeDrawCalls: number;
  maskSize: number[];
  masksAreDistinctCopies: boolean;
  masksClosedIndependently: boolean;
}

// The overlap table is measured once at entry and the coverage mask once per size; the returned image is decoded once.
export async function sessionCacheFixture(): Promise<CacheSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as CacheSummary;
  inputs.renderer.info.autoReset = false;

  const realDecode = window.createImageBitmap.bind(window);
  let decodes = 0;
  window.createImageBitmap = ((...args: unknown[]) => {
    decodes += 1;
    return (realDecode as (...a: unknown[]) => Promise<ImageBitmap>)(...args);
  }) as typeof window.createImageBitmap;
  const opened = await inputs.open();
  window.createImageBitmap = realDecode;
  if (!opened.ok) return { errorCode: opened.error.code } as CacheSummary;
  const session = opened.value;
  activateAll(session);

  const calls = (): number => inputs.renderer.info.render.calls;
  let before = calls();
  const first = await session.coverageMask(512);
  const firstMaskDrawCalls = calls() - before;
  before = calls();
  const second = await session.coverageMask(512);
  const secondMaskDrawCalls = calls() - before;
  before = calls();
  session.applyLayerDrag({ op: 'equalize', amount: 0.5 });
  const equalizeDrawCalls = calls() - before;

  const bitmaps = first.ok && second.ok ? [first.value, second.value] : [];
  const maskSize = first.ok ? [first.value.width, first.value.height] : [];
  const distinct = bitmaps.length === 2 && bitmaps[0] !== bitmaps[1];
  if (bitmaps[0]) bitmaps[0].close();
  const stillOpen = bitmaps[1] ? bitmaps[1].width === 512 : false; // closing one copy leaves the other usable
  bitmaps[1]?.close();
  session.dispose();
  inputs.close();
  return {
    bitmapDecodesDuringCreate: decodes,
    firstMaskDrawCalls,
    secondMaskDrawCalls,
    equalizeDrawCalls,
    maskSize,
    masksAreDistinctCopies: distinct,
    masksClosedIndependently: stillOpen,
  };
}

type VramMark = (stage: string, ledgerMiB: number) => Promise<void>;

// Manual release check (tests/gpu/vram.manual.ts): runs a session through its stages and calls the Node side at each one, which
// reads nvidia-smi once the driver number has settled. The ledger value is what the engine says it holds at that stage.
export async function sessionVramFixture(fileName: string, atlasPx: number): Promise<{ errorCode?: string }> {
  const report = (window as unknown as { vramMark: VramMark }).vramMark;
  const inputs = await prepareInputs(fileName, 4, atlasPx);
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode };
  // The browser batches GL commands and frees deleted textures late; run everything queued and let two frames pass before reading.
  const mark: VramMark = async (stage, ledgerMiB) => {
    inputs.renderer.getContext().finish();
    for (let frame = 0; frame < 2; frame++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await report(stage, ledgerMiB);
  };
  await mark('before session', 0);
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code };
  const session = opened.value;
  activateAll(session);
  await mark('steady', session.getSnapshot().memoryMiB);
  session.beginStroke();
  session.stamp({ point: findSurfacePoint(inputs.model, inputs.set.cameras[0]!), radiusWorld: 0.15 * inputs.model.bounds.radius, hardness: 1, strength: 1, op: 'remove' });
  await mark('in stroke', session.getSnapshot().memoryMiB);
  session.endStroke();
  await mark('after stroke', session.getSnapshot().memoryMiB);
  await bakeHash(session);
  await mark('after bake', session.getSnapshot().memoryMiB);
  session.setDebugProjection(true);
  await mark('debug view on', session.getSnapshot().memoryMiB);
  session.setDebugProjection(false);
  session.dispose();
  await mark('after dispose', 0);
  inputs.close();
  return {};
}

export interface PresetSummary {
  errorCode?: string;
  defaultValues: number[];
  presetValues: number[];
  hashDefault: string;
  hashExplicitNeutral: string;
  hashPreset: string;
  hashPresetAgain: string;
}

// R21/R22 on a real model: the defaults are neutral (giving 0.5 explicitly changes nothing) and the Hunyuan preset is a different, repeatable bake.
export async function sessionPresetFixture(fileName: string): Promise<PresetSummary> {
  const inputs = await prepareInputs(fileName, 4);
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as PresetSummary;
  const bakeWith = async (layerValues: LayerValues): Promise<{ values: number[]; hash: string } | { errorCode: string }> => {
    const opened = await createSession(inputs.renderer, inputs.model, { ...inputs.set, layerValues }, inputs.bitmap, [], {});
    if (!opened.ok) return { errorCode: opened.error.code };
    const values = [...opened.value.getSnapshot().layerValues.v];
    const hash = await bakeHash(opened.value);
    opened.value.dispose();
    return { values, hash };
  };
  const byDefault = await bakeWith(createDefaultLayerValues());
  const explicit = await bakeWith({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
  const preset = await bakeWith(createHunyuanPreset());
  const presetAgain = await bakeWith(createHunyuanPreset());
  inputs.close();
  for (const run of [byDefault, explicit, preset, presetAgain]) if ('errorCode' in run) return { errorCode: run.errorCode } as PresetSummary;
  const ok = (run: typeof byDefault) => run as { values: number[]; hash: string };
  return {
    defaultValues: ok(byDefault).values,
    presetValues: ok(preset).values,
    hashDefault: ok(byDefault).hash,
    hashExplicitNeutral: ok(explicit).hash,
    hashPreset: ok(preset).hash,
    hashPresetAgain: ok(presetAgain).hash,
  };
}

export interface ExportSummary {
  errorCode?: string;
  firstTileCount: number;
  firstAllNeutral: boolean;
  secondTileCount: number;
  afterUndoTileCount: number;
  afterUndoAllNeutral: boolean;
  afterUndoAgainCount: number;
  afterResetTileCount: number;
  afterResetAllNeutral: boolean;
  hashBeforeReload: string;
  hashAfterReload: string;
  seededExportCount: number;
  invalidTileCode?: string;
  valuesRoundTrip: number[];
}

// R38: the tiles and layer values leave through exportState (a tile back at all 1.0 included) and a new session built from them bakes the same.
export async function sessionExportFixture(): Promise<ExportSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as ExportSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as ExportSummary;
  let session = opened.value;
  activateAll(session);

  paintStroke(session, FRONT, 'remove');
  session.beginStroke();
  session.applyLayerDrag({ op: 'add-remove', amount: 0.25 });
  session.endStroke();
  const first = session.exportState();
  const second = session.exportState();
  const firstTiles = first.ok ? first.value.changedBrushTiles : [];
  const valuesRoundTrip = first.ok ? [...first.value.layerValues.v] : [];
  const hashBeforeReload = await bakeHash(session);

  // Undo the drag and then the stroke: the painted tiles are back at all 1.0 and leave as neutral tiles.
  session.undo();
  session.undo();
  const afterUndo = session.exportState();
  const afterUndoAgain = session.exportState();

  // A new session from the first export (record values and tiles) bakes like the session did before the undos.
  session.dispose();
  const reloadedSet: ProjectionSetRecord = { ...inputs.set, layerValues: { v: valuesRoundTrip } };
  const reopened = await createSession(inputs.renderer, inputs.model, reloadedSet, inputs.bitmap, firstTiles, {});
  if (!reopened.ok) return { errorCode: reopened.error.code } as ExportSummary;
  session = reopened.value;
  const hashAfterReload = await bakeHash(session);
  const seeded = session.exportState();
  session.resetAll(); // everything the store holds is deleted: one neutral tile for each
  const afterReset = session.exportState();
  session.dispose();

  const invalid = await createSession(inputs.renderer, inputs.model, inputs.set, inputs.bitmap, [{ layerIndex: 9, tx: 0, ty: 0, size: 64, halfFloats: new Uint16Array(64 * 64) }], {});
  inputs.close();
  const summary: ExportSummary = {
    firstTileCount: firstTiles.length,
    firstAllNeutral: firstTiles.length > 0 && firstTiles.every(isNeutralTile),
    secondTileCount: second.ok ? second.value.changedBrushTiles.length : -1,
    afterUndoTileCount: afterUndo.ok ? afterUndo.value.changedBrushTiles.length : -1,
    afterUndoAllNeutral: afterUndo.ok && afterUndo.value.changedBrushTiles.length > 0 && afterUndo.value.changedBrushTiles.every(isNeutralTile),
    afterUndoAgainCount: afterUndoAgain.ok ? afterUndoAgain.value.changedBrushTiles.length : -1,
    afterResetTileCount: afterReset.ok ? afterReset.value.changedBrushTiles.length : -1,
    afterResetAllNeutral: afterReset.ok && afterReset.value.changedBrushTiles.length > 0 && afterReset.value.changedBrushTiles.every(isNeutralTile),
    hashBeforeReload,
    hashAfterReload,
    seededExportCount: seeded.ok ? seeded.value.changedBrushTiles.length : -1,
    valuesRoundTrip,
  };
  if (!invalid.ok) summary.invalidTileCode = invalid.error.code;
  return summary;
}

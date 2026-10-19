import type { BufferGeometry, ShaderMaterial, WebGLRenderer } from 'three';
import { AllocationLedger } from './budget/allocationLedger';
import type { CameraRecord } from './capture/captureTypes';
import type { EngineError, Result } from './errors';
import type { ProgressHooks } from './hooks';
import type { LoadedModel } from './model/modelTypes';
import { bakeTexture, type BakeResult } from './reproject/bakeTexture';
import { computeCoverageMask } from './reproject/coverageMask';
import { buildDebugProjection, type DebugProjection } from './reproject/debugProjection';
import { computeMapSizePx } from './reproject/reprojectParams';
import { LayerCoverageMaterials } from './reproject/layerCoverageMaterial';
import { setLayerValue } from './reproject/liveBlendMaterial';
import { BrushTileMirror, findInvalidTileRecord } from './session/brushTileMirror';
import { buildSessionGpu, createOrRefreshLiveMaterial, type SessionGpu } from './session/buildSessionResources';
import { createSessionEvents, type SessionEvents } from './session/sessionEvents';
import { claimSessionSlot } from './session/sessionSlot';
import type { BrushTileRecord, ExportedState, ProjectionSetRecord, SessionEventMap, SessionEventName, SessionPhase, SessionSnapshot } from './session/sessionTypes';
import { stampBrush, type BrushStamp } from './weights/stampBrush';
import { addToActiveLayers, equalizeActiveLayers, restoreActiveLayers } from './weights/layerDrag';
import { clampLayerValues, LAYER_COUNT, resetAllLayerValues, resetLayerValue, roundLayerValues, type LayerValues } from './weights/layerValues';
import { UndoStack, type TileKey, type TileStorage } from './weights/undoStack';

const DEBUG_SIZE_PX = 1024;
const OK: Result<void> = { ok: true, value: undefined };

export interface LayerDrag {
  op: 'add-remove' | 'equalize';
  amount: number; // -1 to 1, positive = right
}

export interface BakeOptions {
  sizePx: number;
  signal?: AbortSignal;
}

const failure = (code: EngineError['code'], message: string, error?: unknown): { ok: false; error: EngineError } => ({
  ok: false,
  error: { code, message, ...(error === undefined ? {} : { detail: error instanceof Error ? error.message : String(error) }) },
});

function closeCachedMask(cache: { bitmap: Promise<Result<ImageBitmap>> } | undefined): void {
  void cache?.bitmap.then((mask) => {
    if (mask.ok) mask.value.close();
  });
}

// Everything createSession has built; the session takes ownership.
export interface SessionParts {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  set: ProjectionSetRecord;
  returned: ImageBitmap;
  gpu: SessionGpu;
  ledger: AllocationLedger;
  brushTiles: BrushTileRecord[];
  releaseSlot: () => void;
}

// The resident projection set: live blend, layer values, brush maps with undo, bake, debug view, export and rebuild
// (specs/projection/engine/contracts.md). Create it with createSession; dispose it before dropping it.
export class ProjectionSession {
  private readonly renderer: WebGLRenderer;
  private readonly geometry: BufferGeometry;
  private readonly auxCameras: CameraRecord[];
  private readonly returned: ImageBitmap;
  private readonly ledger: AllocationLedger;
  private readonly cameras: CameraRecord[];
  private readonly atlasSizePx: number;
  private readonly releaseSlot: () => void;
  private readonly events: SessionEvents;
  private readonly mirror: BrushTileMirror;
  private readonly undoStack: UndoStack;
  private readonly material: ShaderMaterial;
  private gpu: SessionGpu;
  private values: LayerValues;
  private active: boolean[] = new Array<boolean>(LAYER_COUNT).fill(false);
  private phase: SessionPhase = 'ready';
  private debug: DebugProjection | undefined;
  private readonly layerCoverage = new LayerCoverageMaterials();
  private strokeOpen = false;
  private touched = new Map<string, TileKey>();
  private maskCache: { sizePx: number; bitmap: Promise<Result<ImageBitmap>> } | undefined;
  private rebuildInFlight: Promise<Result<void>> | undefined;
  private readonly stopBake = new AbortController(); // aborted by dispose(), so a running bake ends

  constructor(parts: SessionParts) {
    this.renderer = parts.renderer;
    this.geometry = parts.geometry;
    this.returned = parts.returned;
    this.ledger = parts.ledger;
    this.gpu = parts.gpu;
    this.releaseSlot = parts.releaseSlot;
    this.cameras = parts.set.cameras;
    this.auxCameras = parts.set.cameras.slice(LAYER_COUNT);
    this.atlasSizePx = parts.set.atlas.sizePx;
    this.values = clampLayerValues(parts.set.layerValues);
    this.mirror = new BrushTileMirror(parts.gpu.brush.mapSizePx);
    this.mirror.seed(parts.brushTiles);
    const storage: TileStorage = {
      readTile: (key) => this.gpu.brush.readTile(key),
      writeTile: (key, halfFloats) => {
        this.gpu.brush.writeTile(key, halfFloats);
        this.mirror.set(key, halfFloats);
      },
    };
    this.undoStack = new UndoStack(storage);
    this.material = createOrRefreshLiveMaterial(this.gpu);
    this.applyValuesToMaterial();
    this.events = createSessionEvents(this.buildSnapshot());
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  get liveBlendMaterial(): ShaderMaterial {
    return this.material;
  }

  // What the viewport shows on the model now: the live blend, or the debug view while it is on.
  get displayMaterial(): ShaderMaterial {
    return this.debug?.material ?? this.material;
  }

  // Mode R16: the material that shows every texel layer `layer` can see at one brightness, for the viewport's flash. Owned by the
  // session (the same material every time) and freed by dispose().
  layerCoverageMaterial(layer: number): Result<ShaderMaterial> {
    const blocked = this.checkUsable() ?? this.checkLayer(layer);
    if (blocked) return blocked;
    return { ok: true, value: this.layerCoverage.materialFor(this.gpu.core, layer) };
  }

  getSnapshot(): SessionSnapshot {
    return this.events.getSnapshot();
  }

  on<K extends SessionEventName>(event: K, listener: (payload: SessionEventMap[K]) => void): () => void {
    return this.events.on(event, listener);
  }

  setLayerActive(layer: number, active: boolean): Result<void> {
    const blocked = this.checkEditable() ?? this.checkLayer(layer);
    if (blocked) return blocked;
    this.active = this.active.map((value, i) => (i === layer ? active : value));
    this.publish();
    return OK;
  }

  applyLayerDrag(drag: LayerDrag): Result<void> {
    return this.edit(() => {
      const amount = Math.min(1, Math.max(-1, Number.isFinite(drag.amount) ? drag.amount : 0));
      if (drag.op === 'add-remove') this.values = addToActiveLayers(this.values, this.active, amount);
      else this.values = amount >= 0 ? equalizeActiveLayers(this.values, this.active, amount, this.gpu.overlap) : restoreActiveLayers(this.values, this.active, amount);
      this.applyValuesToMaterial();
    });
  }

  beginStroke(): Result<void> {
    const blocked = this.checkEditable();
    if (blocked) return blocked;
    if (!this.strokeOpen) this.openStroke();
    return OK;
  }

  stamp(stamp: BrushStamp): Result<void> {
    return this.edit(() => {
      const tiles = stampBrush(this.renderer, this.gpu.brush, this.gpu.core, stamp, this.active, this.values.v, (keys) => this.undoStack.captureBefore(keys));
      for (const key of tiles) this.touched.set(`${key.layer}/${key.tx}/${key.ty}`, key);
    });
  }

  endStroke(): Result<void> {
    const blocked = this.checkEditable();
    if (blocked) return blocked;
    if (this.strokeOpen) this.closeStroke();
    this.publish();
    return OK;
  }

  undo(): Result<void> {
    return this.step(() => this.undoStack.undo());
  }

  redo(): Result<void> {
    return this.step(() => this.undoStack.redo());
  }

  // R27 level 1: the layer's value back to 0.5 and its brush deleted, as one undo entry.
  resetLayer(layer: number): Result<void> {
    const invalid = this.checkEditable() ?? this.checkLayer(layer);
    if (invalid) return invalid;
    return this.edit(() => {
      this.undoStack.captureBefore(this.mirror.keysOfLayer(layer));
      this.gpu.brush.clearLayer(layer);
      this.mirror.clearLayer(layer);
      this.values = resetLayerValue(this.values, layer);
      this.applyValuesToMaterial();
    });
  }

  // R27 level 2: every value back to 0.5 and every brush deleted, as one undo entry.
  resetAll(): Result<void> {
    return this.edit(() => {
      this.undoStack.captureBefore(Array.from({ length: LAYER_COUNT }, (_, layer) => this.mirror.keysOfLayer(layer)).flat());
      this.gpu.brush.clearAll();
      this.mirror.clearAll();
      this.values = resetAllLayerValues();
      this.applyValuesToMaterial();
    });
  }

  setDebugProjection(on: boolean): Result<void> {
    const blocked = this.checkUsable();
    if (blocked) return blocked;
    if (on === (this.debug !== undefined)) return OK;
    if (!on) {
      this.debug?.dispose();
      this.debug = undefined;
    } else {
      const built = this.buildDebug();
      if (!built.ok) return built;
    }
    this.publish();
    return OK;
  }

  // R33: UV-space image of the texels any camera can see. Computed on the first request for a size and kept; every caller gets its own copy.
  async coverageMask(sizePx: number): Promise<Result<ImageBitmap>> {
    const blocked = this.checkUsable();
    if (blocked) return blocked;
    if (!this.maskCache || this.maskCache.sizePx !== sizePx) {
      closeCachedMask(this.maskCache);
      this.maskCache = { sizePx, bitmap: computeCoverageMask(this.renderer, this.geometry, this.gpu.core, this.auxCameras, sizePx, this.ledger) };
    }
    const cache = this.maskCache;
    const mask = await cache.bitmap;
    if (!mask.ok) {
      if (this.maskCache === cache) this.maskCache = undefined;
      return mask;
    }
    try {
      return { ok: true, value: await createImageBitmap(mask.value) };
    } catch (error) {
      return failure('internal', 'The coverage mask could not be copied.', error);
    }
  }

  async bake(options: BakeOptions): Promise<Result<BakeResult>> {
    const blocked = this.checkUsable();
    if (blocked) return blocked;
    if (this.phase === 'baking') return failure('internal', 'A bake is already running.');
    this.setPhase('baking');
    try {
      const signal = options.signal ? AbortSignal.any([options.signal, this.stopBake.signal]) : this.stopBake.signal;
      const hooks: ProgressHooks = { onProgress: (update) => this.events.emitProgress(update), signal };
      const baked = await bakeTexture(this.renderer, this.geometry, this.gpu.core, this.gpu.aux.target.texture, this.values.v, options.sizePx, this.ledger, hooks, this.gpu.brush);
      return this.isPhase('disposed') ? this.abortedError() : baked;
    } catch (error) {
      return this.isPhase('disposed') ? this.abortedError() : failure('internal', 'The bake failed.', error);
    } finally {
      if (this.isPhase('baking')) this.setPhase('ready');
    }
  }

  // R38: the layer values and every brush tile that differs from the last export; works while the context is lost.
  exportState(): Result<ExportedState> {
    if (this.phase === 'disposed') return this.abortedError();
    return { ok: true, value: { layerValues: { v: [...this.values.v] }, changedBrushTiles: this.mirror.exportChanges() } };
  }

  // R38: after context loss, rebuilds the GPU set from the original inputs, writes the brush tiles back from the CPU copy and
  // keeps layer values, active layers and the undo history.
  // A second call while one is running gets the same result instead of starting another build.
  rebuild(hooks: ProgressHooks = {}): Promise<Result<void>> {
    if (this.phase === 'disposed') return Promise.resolve(this.abortedError());
    if (this.renderer.getContext().isContextLost()) return Promise.resolve(failure('context-lost', 'The graphics context is still lost.'));
    this.rebuildInFlight ??= this.runRebuild(hooks).finally(() => {
      this.rebuildInFlight = undefined;
    });
    return this.rebuildInFlight;
  }

  private async runRebuild(hooks: ProgressHooks): Promise<Result<void>> {
    this.dropOpenStroke();
    this.setPhase('rebuilding');
    this.discardGpu();
    const built = await buildSessionGpu(
      this.renderer,
      { geometry: this.geometry, cameras: this.cameras, returned: this.returned, atlasSizePx: this.atlasSizePx, brushTiles: this.mirror.listTiles(), overlap: this.gpu.overlap },
      this.ledger,
      { ...hooks, onProgress: (update) => { hooks.onProgress?.(update); this.events.emitProgress(update); } },
    );
    if (!built.ok) {
      this.events.emitError(built.error);
      return built;
    }
    if (this.isPhase('disposed')) {
      built.value.dispose();
      return this.abortedError();
    }
    this.gpu = built.value;
    createOrRefreshLiveMaterial(this.gpu, this.material);
    this.layerCoverage.refresh(this.gpu.core);
    this.applyValuesToMaterial();
    if (this.debug) this.buildDebug();
    this.setPhase('ready');
    return OK;
  }

  dispose(): void {
    if (this.phase === 'disposed') return;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.stopBake.abort();
    this.dropOpenStroke();
    this.discardGpu();
    this.debug = undefined;
    this.material.dispose();
    this.layerCoverage.dispose();
    closeCachedMask(this.maskCache);
    this.maskCache = undefined;
    this.phase = 'disposed';
    this.events.update({ phase: 'disposed', memoryMiB: this.ledger.totalMiB, debugOn: false });
    this.events.close();
    this.releaseSlot();
  }

  private readonly onContextLost = (): void => {
    if (this.phase === 'disposed') return;
    this.dropOpenStroke();
    this.setPhase('rebuilding');
    this.events.emitError({ code: 'context-lost', message: 'The graphics context was lost. Call rebuild() when it is restored.' });
  };

  private buildDebug(): Result<void> {
    this.debug?.dispose();
    this.debug = undefined;
    const built = buildDebugProjection(this.renderer, this.geometry, this.gpu.core, this.auxCameras, DEBUG_SIZE_PX, this.ledger);
    if (!built.ok) return built;
    this.debug = built.value;
    return OK;
  }

  // Frees the GPU set and the debug view; safe when the context is already gone.
  private discardGpu(): void {
    try {
      this.debug?.dispose();
      this.gpu.dispose();
    } catch {
      // The context may already be lost; the objects are gone with it.
    }
    this.ledger.clear();
  }

  private openStroke(): void {
    this.undoStack.beginStroke(this.values);
    this.touched = new Map();
    this.strokeOpen = true;
  }

  // Ends the open stroke: values are rounded (R28), the touched tiles are copied to the CPU mirror, the undo entry is made and
  // the stamps' scratch buffer is released.
  private closeStroke(): void {
    this.values = roundLayerValues(this.values);
    this.applyValuesToMaterial();
    for (const key of this.touched.values()) this.mirror.set(key, this.gpu.brush.readTile(key));
    this.undoStack.endStroke(this.values);
    this.gpu.brush.releaseScratch();
    this.touched = new Map();
    this.strokeOpen = false;
  }

  private dropOpenStroke(): void {
    if (!this.strokeOpen) return;
    this.undoStack.cancelStroke();
    try {
      this.gpu.brush.releaseScratch();
    } catch {
      // The context may already be lost; the scratch buffer is gone with it.
    }
    this.touched = new Map();
    this.strokeOpen = false;
  }

  // One edit: inside the caller's stroke, or as its own one-entry stroke.
  private edit(run: () => void): Result<void> {
    const blocked = this.checkEditable();
    if (blocked) return blocked;
    const implicit = !this.strokeOpen;
    if (implicit) this.openStroke();
    try {
      run();
      if (implicit) this.closeStroke();
    } catch (error) {
      this.dropOpenStroke();
      return failure('internal', 'The edit could not be applied.', error);
    }
    this.publish();
    return OK;
  }

  private step(run: () => LayerValues | undefined): Result<void> {
    const blocked = this.checkEditable();
    if (blocked) return blocked;
    if (this.strokeOpen) return OK;
    try {
      const values = run();
      if (values) {
        this.values = values;
        this.applyValuesToMaterial();
      }
    } catch (error) {
      return failure('internal', 'The undo step could not be applied.', error);
    }
    this.publish();
    return OK;
  }

  private applyValuesToMaterial(): void {
    this.values.v.forEach((value, layer) => setLayerValue(this.material, layer, value));
  }

  // The phase as it is now: other code (a context-lost event, dispose) can change it while an await or a long call is running.
  private isPhase(phase: SessionPhase): boolean {
    return this.phase === phase;
  }

  private setPhase(phase: SessionPhase): void {
    this.phase = phase;
    this.publish();
  }

  private buildSnapshot(): SessionSnapshot {
    return {
      activeLayers: this.active,
      layerValues: this.values,
      canUndo: this.undoStack.canUndo,
      canRedo: this.undoStack.canRedo,
      debugOn: this.debug !== undefined,
      memoryMiB: this.ledger.totalMiB,
      phase: this.phase,
    };
  }

  private publish(): void {
    if (this.phase !== 'disposed') this.events.update(this.buildSnapshot());
  }

  private abortedError(): { ok: false; error: EngineError } {
    return failure('aborted', 'The projection session was disposed.');
  }

  // Not disposed and not waiting for a rebuild.
  private checkUsable(): { ok: false; error: EngineError } | undefined {
    if (this.phase === 'disposed') return this.abortedError();
    if (this.phase === 'rebuilding') return failure('context-lost', 'The graphics context was lost; the session is waiting for rebuild().');
    return undefined;
  }

  private checkEditable(): { ok: false; error: EngineError } | undefined {
    return this.checkUsable();
  }

  private checkLayer(layer: number): { ok: false; error: EngineError } | undefined {
    return Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT ? undefined : failure('internal', `Layer ${layer} does not exist; layers are 0 to ${LAYER_COUNT - 1}.`);
  }
}

// Enters a projection set: claims the one session slot (R34), builds the GPU set from the returned image (decoded once by the
// caller) and the stored brush tiles, and measures the overlap table once. The session keeps `returned` until dispose().
export async function createSession(
  renderer: WebGLRenderer,
  model: LoadedModel,
  set: ProjectionSetRecord,
  returned: ImageBitmap,
  brushTiles: BrushTileRecord[],
  hooks: ProgressHooks = {},
): Promise<Result<ProjectionSession>> {
  const releaseSlot = claimSessionSlot();
  if (!releaseSlot) return failure('session-active', 'Another projection session is still open; dispose it first.');
  const refuse = (error: EngineError): { ok: false; error: EngineError } => {
    releaseSlot();
    return { ok: false, error };
  };
  if (set.cameras.length < LAYER_COUNT) return refuse({ code: 'internal', message: 'A projection set needs the six core cameras.' });
  if (findInvalidTileRecord(brushTiles, computeMapSizePx(set.atlas.sizePx))) return refuse({ code: 'internal', message: 'A stored brush tile does not fit the brush maps.' });

  const ledger = new AllocationLedger();
  try {
    const gpu = await buildSessionGpu(renderer, { geometry: model.geometry, cameras: set.cameras, returned, atlasSizePx: set.atlas.sizePx, brushTiles }, ledger, hooks);
    if (!gpu.ok) return refuse(gpu.error);
    return { ok: true, value: new ProjectionSession({ renderer, geometry: model.geometry, set, returned, gpu: gpu.value, ledger, brushTiles, releaseSlot }) };
  } catch (error) {
    return refuse({ code: 'internal', message: 'The projection session could not be created.', detail: error instanceof Error ? error.message : String(error) });
  }
}

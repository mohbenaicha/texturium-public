import type { ShaderMaterial, WebGLRenderer } from 'three';
import { engineFailure, type EngineError, type Result } from './errors';
import type { ProgressHooks } from './hooks';
import type { BakeResult } from './reproject/bakeTexture';
import { setLayerValue } from './reproject/liveBlendMaterial';
import { resolveMaxAngleDeg } from './reproject/maxAngle';
import { BrushMapStore } from './session/brushMapStore';
import type { SessionParts } from './session/createSession';
import { LayerWeightState, type LayerDrag } from './session/layerWeightState';
import { LiveDisplay } from './session/liveDisplay';
import { SET_KIND_POLICY, stampOpFor, type SetKind, type SetPolicy } from './session/setPolicy';
import { ResidentGpuSet } from './session/residentGpuSet';
import { createSessionEvents, type SessionEvents } from './session/sessionEvents';
import { SessionLifecycle } from './session/sessionLifecycle';
import type { ExportedState, SessionEventMap, SessionEventName, SessionSnapshot } from './session/sessionTypes';
import { LAYER_COUNT, type LayerValues } from './weights/layerValues';
import type { BrushStamp } from './weights/stampBrush';
import { UndoStack, type TileKey } from './weights/undoStack';

import type { ExistingLabels as ExistingLabelsInput } from './session/existingLabels';

export type { LayerDrag } from './session/layerWeightState';
export type { ExistingLabelsInput };

interface BakeOptions {
  sizePx: number;
  fill?: boolean; // R56: fill the visible texels no view reaches (R18); default false
  hiddenTexels?: Uint8Array | null; // R56: sizePx squared, 1 under a hidden triangle; never written, filled or dilated
  signal?: AbortSignal;
}

const OK: Result<void> = { ok: true, value: undefined };
const MIN_PREVIEW_PX = 16;
const MAX_PREVIEW_PX = 1024;

// The resident projection set: live blend, layer values, brush maps with undo, bake, debug view, export and rebuild
// (specs/projection/engine/contracts.md). Create it with createSession; dispose it before dropping it.
// The facade: layer weights, brush maps, the GPU set, what is shown of it and the phase each have an owner (architecture.md, "Session collaborators");
// what stays here is the public API, the order of an edit (values, material, mirror, undo), bake, export, events and dispose.
export class ProjectionSession {
  private readonly renderer: WebGLRenderer;
  private readonly releaseSlot: () => void;
  private readonly events: SessionEvents;
  private readonly lifecycle = new SessionLifecycle();
  private maskOpacity = 1; // mask-mode R9: resets to 1 on entering a set
  private maxAngleDeg: number; // R55: stored with the set
  private maxAngleUnexported = false; // changed since the last exportState
  private readonly kind: SetKind;
  private readonly policy: SetPolicy;
  private readonly weights: LayerWeightState;
  private readonly brush: BrushMapStore;
  private readonly undoStack: UndoStack;
  private readonly gpuSet: ResidentGpuSet;
  private readonly display: LiveDisplay;
  private strokeOpen = false;
  private touched = new Map<string, TileKey>();
  private rebuildInFlight: Promise<Result<void>> | undefined;
  private revision = 0; // weightRevision
  private readonly stopBake = new AbortController(); // aborted by dispose(), so a running bake ends

  constructor(parts: SessionParts) {
    this.renderer = parts.renderer;
    this.releaseSlot = parts.releaseSlot;
    this.kind = parts.set.kind ?? 'albedo';
    this.policy = SET_KIND_POLICY[this.kind];
    this.maxAngleDeg = resolveMaxAngleDeg(parts.set.maxAngleDeg);
    this.gpuSet = new ResidentGpuSet({ renderer: parts.renderer, geometry: parts.geometry, cameras: parts.set.cameras, atlases: parts.set.atlases, images: parts.images, gpu: parts.gpu, ledger: parts.ledger, cutCos: parts.cutCos, policy: this.policy, ...(this.policy.upload === 'palette-snap' ? { palette: parts.set.palette ?? [] } : {}) });
    this.display = new LiveDisplay(this.gpuSet, { renderer: parts.renderer, geometry: parts.geometry, cameras: parts.set.cameras, ledger: parts.ledger, cutCos: parts.cutCos });
    if (this.policy.underlay && parts.underlay) this.display.setUnderlay(parts.underlay);
    this.weights = new LayerWeightState(parts.set.layerValues, parts.set.cameras.slice(0, LAYER_COUNT).map((camera) => camera.imageIndex !== null), this.policy.maxActiveLayers);
    this.brush = new BrushMapStore(() => this.gpuSet.brushMaps, parts.gpu.brush.mapSizePx, parts.brushTiles);
    this.undoStack = new UndoStack(this.brush);
    this.syncMaterial();
    this.events = createSessionEvents(this.buildSnapshot());
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  get liveBlendMaterial(): ShaderMaterial {
    return this.gpuSet.liveMaterial;
  }

  // What the viewport shows on the model now: the live blend, or the debug view while it is on.
  get displayMaterial(): ShaderMaterial {
    return this.display.material;
  }

  // Mode R16: the material that shows every texel layer `layer` can see at one brightness, for the viewport's flash. Owned by the
  // session (the same material every time) and freed by dispose().
  layerCoverageMaterial(layer: number): Result<ShaderMaterial> {
    const blocked = this.lifecycle.checkUsable() ?? this.checkLayer(layer);
    if (blocked) return blocked;
    return { ok: true, value: this.display.layerCoverageMaterial(layer) };
  }

  // R54: counts the changes that can alter a layer's weights (stamps, drags, undo and redo steps, resets, rolled-back edits); a caller that
  // keeps a weight preview compares it with the number it made the preview at. Not in the snapshot: reading it costs nothing and wakes nobody.
  get weightRevision(): number {
    return this.revision;
  }

  // R54: one core layer's share of the live blend as a square grey picture in its image space (black = no weight, white = all of it).
  // The target it draws on is freed before this returns; the caller closes the bitmap.
  async layerWeightPreview(layer: number, sizePx: number): Promise<Result<ImageBitmap>> {
    const blocked = this.lifecycle.checkUsable() ?? this.checkLayer(layer);
    if (blocked) return blocked;
    if (!Number.isInteger(sizePx) || sizePx < MIN_PREVIEW_PX || sizePx > MAX_PREVIEW_PX) {
      return engineFailure('internal', `A weight preview is ${MIN_PREVIEW_PX} to ${MAX_PREVIEW_PX} px wide.`);
    }
    return this.display.layerWeightShare(layer, sizePx);
  }

  getSnapshot(): SessionSnapshot {
    return this.events.getSnapshot();
  }

  on<K extends SessionEventName>(event: K, listener: (payload: SessionEventMap[K]) => void): () => void {
    return this.events.on(event, listener);
  }

  setLayerActive(layer: number, active: boolean): Result<void> {
    const blocked = this.lifecycle.checkUsable() ?? this.checkLayer(layer);
    if (blocked) return blocked;
    this.weights.setActive(layer, active);
    this.publish();
    return OK;
  }

  applyLayerDrag(drag: LayerDrag): Result<void> {
    return this.edit(() => this.changeValues(() => this.weights.applyDrag(drag, this.gpuSet.overlap)));
  }

  beginStroke(): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (!this.strokeOpen) this.openStroke();
    return OK;
  }

  stamp(stamp: BrushStamp): Result<void> {
    return this.edit(() => {
      this.revision += 1;
      const tiles = this.gpuSet.stamp({ ...stamp, op: stampOpFor(this.policy, stamp.op) }, this.weights.active, this.weights.values.v, (keys) => this.undoStack.captureBefore(keys), this.weights.enabled);
      for (const key of tiles) this.touched.set(`${key.layer}/${key.tx}/${key.ty}`, key);
    });
  }

  endStroke(): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    try {
      if (this.strokeOpen) this.closeStroke();
    } catch (error) {
      this.rollbackOpenStroke();
      this.publish();
      return engineFailure('internal', 'The stroke could not be ended.', error);
    }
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
    const invalid = this.lifecycle.checkUsable() ?? this.checkLayer(layer);
    if (invalid) return invalid;
    return this.edit(() => {
      this.undoStack.captureBefore(this.brush.keysOfLayer(layer));
      this.brush.clearLayer(layer);
      this.changeValues(() => this.weights.resetLayer(layer));
    });
  }

  // R27 level 2: every value back to 0.5 and every brush deleted, as one undo entry.
  resetAll(): Result<void> {
    return this.edit(() => {
      this.undoStack.captureBefore(this.brush.keysOfAllLayers());
      this.brush.clearAll();
      this.changeValues(() => this.weights.resetAll());
    });
  }

  setDebugProjection(on: boolean): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    const changed = this.display.debugOn !== on;
    const result = this.display.setDebug(on);
    if (result.ok && changed) this.publish(); // R57: setDebug(true) has switched the existing view off
    return result;
  }

  // mask-mode R9: how much of the mask colour shows over the albedo underlay, 0 to 1. Display only: it never reaches the bake, the
  // brush maps or the exported state. Does nothing unless the set has an underlay.
  setMaskOpacity(value: number): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (!this.policy.underlay || !this.display.hasUnderlay || !Number.isFinite(value)) return OK;
    const next = Math.min(1, Math.max(0, value));
    if (next === this.maskOpacity) return OK;
    this.maskOpacity = next;
    this.display.setMaskOpacity(next);
    this.publish();
    return OK;
  }

  // R55: the set's max projection angle in degrees (10 to 90, clamped; a non-finite value is ignored). One uniform write, no rebuild; not an
  // undo step. It changes what every weight is, so a weight preview made before it is stale (R54).
  setMaxAngle(degrees: number): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (!Number.isFinite(degrees)) return OK;
    const next = resolveMaxAngleDeg(degrees);
    if (next === this.maxAngleDeg) return OK;
    this.maxAngleDeg = next;
    this.maxAngleUnexported = true;
    this.revision += 1;
    this.display.setMaxAngle(next);
    this.publish();
    return OK;
  }

  // R33: see LiveDisplay.coverageMask. The snapshot is not republished, as before.
  async coverageMask(sizePx: number): Promise<Result<ImageBitmap>> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    return this.display.coverageMask(sizePx);
  }

  // R56: the one resident start image (RGBA8 in UV space, any square size, row 0 is v = 0), or null for none. Every bake and the existing view (R57) read it
  // in place. A bake that is running keeps the start it began with only if the caller does not change the bytes.
  setStart(image: { width: number; height: number; data: Uint8ClampedArray } | null): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (image !== null && image.width !== image.height) return engineFailure('internal', 'The start image must be square.');
    const set = this.display.setStart(image?.data ?? null, image?.width ?? 0);
    if (set.ok) this.publish();
    return set;
  }

  // R57: a mask set's existing labels (one byte per texel, sizePx squared; 255 = none) and their palette (up to 32 entries); null clears them.
  setExistingLabels(input: ExistingLabelsInput | null): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    const set = this.display.setLabels(input === null ? null : { labels: input.labels, palette: input.palette }, input === null ? 0 : Math.round(Math.sqrt(input.labels.length)));
    if (set.ok) this.publish();
    return set;
  }

  // R57: shows the start image (albedo set) or the existing labels (mask set) at texels no layer reaches. Display only; off after every entry.
  setExistingView(on: boolean): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (on === this.display.existingOn || (on && this.display.debugOn)) return OK; // the debug view replaces the blend this draws on
    this.display.setExistingView(on);
    this.publish();
    return OK;
  }

  async bake(options: BakeOptions): Promise<Result<BakeResult>> {
    const blocked = this.lifecycle.beginBake();
    if (blocked) return blocked;
    this.publish();
    try {
      const signal = options.signal ? AbortSignal.any([options.signal, this.stopBake.signal]) : this.stopBake.signal;
      const hooks: ProgressHooks = { onProgress: (update) => this.events.emitProgress(update), signal };
      const baked = await this.gpuSet.bake(this.weights.values.v, options.sizePx, hooks, { ...(options.fill === undefined ? {} : { fill: options.fill }), ...(options.hiddenTexels === undefined ? {} : { hiddenTexels: options.hiddenTexels }) }, this.display.startAtSize(options.sizePx) ?? undefined);
      return this.lifecycle.is('disposed') ? this.abortedError() : baked;
    } catch (error) {
      return this.lifecycle.is('disposed') ? this.abortedError() : engineFailure('internal', 'The bake failed.', error);
    } finally {
      if (this.lifecycle.is('baking')) {
        this.lifecycle.endBake();
        this.publish();
      }
    }
  }

  // R38: the layer values, every brush tile that differs from the last export, and the max angle (R55) if it differs too; works while
  // the context is lost.
  exportState(): Result<ExportedState> {
    if (this.lifecycle.is('disposed')) return this.abortedError();
    const changedBrushTiles = this.brush.exportChanges();
    const maxAngle = this.maxAngleUnexported ? { maxAngleDeg: this.maxAngleDeg } : {};
    this.maxAngleUnexported = false;
    return { ok: true, value: { layerValues: { v: [...this.weights.values.v] }, changedBrushTiles, ...maxAngle } };
  }

  // R38: after context loss, rebuilds the GPU set from the original inputs, writes the brush tiles back from the CPU copy and
  // keeps layer values, active layers and the undo history.
  // A second call while one is running gets the same result instead of starting another build.
  rebuild(hooks: ProgressHooks = {}): Promise<Result<void>> {
    if (this.lifecycle.is('disposed')) return Promise.resolve(this.abortedError());
    if (this.renderer.getContext().isContextLost()) return Promise.resolve(engineFailure('context-lost', 'The graphics context is still lost.'));
    this.rebuildInFlight ??= this.runRebuild(hooks).finally(() => {
      this.rebuildInFlight = undefined;
    });
    return this.rebuildInFlight;
  }

  // A failed build leaves the phase at `rebuilding` and the maps freed; that is what keeps every edit refused until a rebuild works.
  private async runRebuild(hooks: ProgressHooks): Promise<Result<void>> {
    this.dropOpenStroke();
    this.lifecycle.enterRebuilding();
    this.publish();
    // dispose() cancels the build, so it stops before it opens the next image
    const signal = hooks.signal ? AbortSignal.any([hooks.signal, this.stopBake.signal]) : this.stopBake.signal;
    this.display.releaseForRebuild(); // before the GPU set it was made from is freed
    const built = await this.gpuSet.buildReplacement(this.brush.listTiles(), { ...hooks, signal, onProgress: (update) => { hooks.onProgress?.(update); this.events.emitProgress(update); } });
    if (!built.ok) {
      this.events.emitError(built.error); // nothing is delivered once dispose() has closed the events
      return built;
    }
    if (this.lifecycle.is('disposed')) {
      built.value.dispose();
      return this.abortedError();
    }
    this.gpuSet.adopt(built.value);
    this.display.refreshAfterRebuild();
    this.syncMaterial();
    this.lifecycle.finishRebuild();
    this.publish();
    return OK;
  }

  // Order: stop the bake, drop an open stroke (its scratch buffer is released while the maps still live), free the GPU set, close
  // the lifecycle, push the final snapshot straight to the events (publish() is silent once disposed), close the events, and free
  // the session slot last.
  dispose(): void {
    if (this.lifecycle.is('disposed')) return;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.stopBake.abort();
    this.dropOpenStroke();
    this.display.releaseForRebuild(); // the debug view goes before the GPU set, the rest of the display after it
    this.gpuSet.dispose();
    this.display.dispose();
    this.lifecycle.close();
    this.events.update({ phase: 'disposed', memoryMiB: this.gpuSet.memoryMiB, debugOn: false });
    this.events.close();
    this.releaseSlot();
  }

  private readonly onContextLost = (): void => {
    if (this.lifecycle.is('disposed')) return;
    this.dropOpenStroke();
    this.lifecycle.enterRebuilding();
    this.publish();
    this.events.emitError({ code: 'context-lost', message: 'The graphics context was lost. Call rebuild() when it is restored.' });
  };

  private openStroke(): void {
    this.undoStack.beginStroke(this.weights.values);
    this.touched = new Map();
    this.strokeOpen = true;
  }

  // Ends the open stroke. Order matters: the values are rounded (R28) and shown on the material first, both before
  // undoStack.endStroke records the values after; then the touched tiles are copied to the CPU mirror and the undo entry is
  // made; the stamps' scratch buffer is released last. Once the entry exists the stroke is over: a failed release does not undo
  // it (the buffer is freed with the maps at the next rebuild or dispose).
  private closeStroke(): void {
    this.changeValues(() => this.weights.round());
    this.brush.commit(this.touched.values());
    this.undoStack.endStroke(this.weights.values);
    this.touched = new Map();
    this.strokeOpen = false;
    try {
      this.brush.releaseScratch();
    } catch {
      // See above.
    }
  }

  // R29: a failed edit or end of stroke puts the stroke's tiles (maps and CPU copy) and layer values back and makes no undo entry.
  // If the tiles cannot all be put back on the GPU, the CPU copy and the values are right anyway and the session goes to
  // `rebuilding`: rebuild() writes the maps again from the CPU copy.
  private rollbackOpenStroke(): void {
    if (!this.strokeOpen) return;
    this.revision += 1; // the tiles of the failed edit are put back
    let restored = true;
    try {
      const rolled = this.undoStack.rollbackStroke();
      if (rolled) {
        restored = rolled.restored;
        this.changeValues(() => this.weights.restore(rolled.values));
      }
    } catch {
      restored = false;
    }
    this.dropOpenStroke();
    if (!restored) {
      this.lifecycle.enterRebuilding();
      this.events.emitError({ code: 'internal', message: 'The brush maps could not be restored after a failed edit. Call rebuild().' });
    }
  }

  private dropOpenStroke(): void {
    if (!this.strokeOpen) return;
    this.undoStack.cancelStroke();
    try {
      this.brush.releaseScratch();
    } catch {
      // The context may already be lost; the scratch buffer is gone with it.
    }
    this.touched = new Map();
    this.strokeOpen = false;
  }

  // One edit: inside the caller's stroke, or as its own one-entry stroke.
  private edit(run: () => void): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    const implicit = !this.strokeOpen;
    if (implicit) this.openStroke();
    try {
      run();
      if (implicit) this.closeStroke();
    } catch (error) {
      this.rollbackOpenStroke();
      this.publish();
      return engineFailure('internal', 'The edit could not be applied.', error);
    }
    this.publish();
    return OK;
  }

  private step(run: () => LayerValues | undefined): Result<void> {
    const blocked = this.lifecycle.checkUsable();
    if (blocked) return blocked;
    if (this.strokeOpen) return OK;
    this.revision += 1; // an undo or redo step also puts brush tiles back, with or without values
    try {
      const values = run();
      if (values) this.changeValues(() => this.weights.restore(values));
    } catch (error) {
      return engineFailure('internal', 'The undo step could not be applied.', error);
    }
    this.publish();
    return OK;
  }

  // Every change to the layer values goes through here, so the live material never shows other values than the weights hold.
  private changeValues(change: () => void): void {
    this.revision += 1;
    change();
    this.syncMaterial();
  }

  private syncMaterial(): void {
    this.weights.values.v.forEach((value, layer) => setLayerValue(this.gpuSet.liveMaterial, layer, value));
  }

  private buildSnapshot(): SessionSnapshot {
    return {
      kind: this.kind,
      maxActiveLayers: this.policy.maxActiveLayers,
      underlay: this.policy.underlay && this.display.hasUnderlay,
      maskOpacity: this.maskOpacity,
      maxAngleDeg: this.maxAngleDeg,
      activeLayers: this.weights.active,
      enabledLayers: this.weights.enabled,
      layerValues: this.weights.values,
      canUndo: this.undoStack.canUndo,
      canRedo: this.undoStack.canRedo,
      debugOn: this.display.debugOn,
      existingOn: this.display.existingOn,
      existingAvailable: this.display.existingAvailable,
      memoryMiB: this.gpuSet.memoryMiB,
      phase: this.lifecycle.phase,
    };
  }

  // Pushes the snapshot after each call that changed it (the exceptions: dispose pushes its final one itself, a failed rebuild
  // emits `error` without a snapshot, and coverageMask changes the ledger without one).
  private publish(): void {
    if (!this.lifecycle.is('disposed')) this.events.update(this.buildSnapshot());
  }

  private abortedError(): { ok: false; error: EngineError } {
    return engineFailure('aborted', 'The projection session was disposed.');
  }

  private checkLayer(layer: number): { ok: false; error: EngineError } | undefined {
    if (!this.weights.hasLayer(layer)) return engineFailure('internal', `Layer ${layer} does not exist; layers are 0 to ${LAYER_COUNT - 1}.`);
    return this.weights.isEnabled(layer) ? undefined : engineFailure('internal', `Layer ${layer} has no image in this set and cannot be changed.`);
  }
}

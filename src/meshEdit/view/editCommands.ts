import type { BufferGeometry, Matrix4, Scene, Vector3 } from 'three';
import type { HistoryEntry } from '../model/editHistory';
import type { EditableMesh } from '../model/editableMesh';
import { computePivot } from '../model/computePivot';
import { setElementsHidden } from '../model/hiddenElements';
import { remapSelection } from '../model/remapSelection';
import { changeSelection, type SelectionChange } from '../model/selectionState';
import { captureStart, restoreStart, selectTargets, transformFromStart, type StartCopy, type TransformTarget } from '../model/transformElements';
import { weldByDistance, type MergeReport } from '../model/weldByDistance';
import type { ModelAsset } from '../../viewport/loadModelAsset';
import { buildEditedScene } from './buildEditedAsset';
import {
  checkEditable,
  createSessionState,
  disposeSessionState,
  hiddenGlobalIds,
  rebuildDisplay,
  toGlobalIds,
  toLocalSets,
  totalElements,
  touchGeometry,
  worldOf,
  type EditRefusal,
  type SessionMesh,
  type SessionState,
} from './sessionState';

export type MergeResult = { ok: true; report: MergeReport } | { ok: false; reason: 'would-empty-mesh' };

export interface EditSession {
  selection(): ReadonlySet<number>;
  select(op: SelectionChange, elements: readonly number[]): void;
  elementCount(): number;
  isHidden(element: number): boolean;
  hide(elements: readonly number[]): void;
  showAll(): void;
  toggleHidden(element: number): void;
  pivot(): Vector3 | null;
  isTransforming(): boolean;
  beginTransform(): void;
  previewTransform(delta: Matrix4): void;
  commitTransform(): void;
  cancelTransform(): void;
  merge(distance: number): MergeResult;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  hasChanges(): boolean;
  changesShape(): boolean;
  changesHiddenSet(): boolean;
  buildEditedScene(scratch: ModelAsset): Scene; // R25: `scratch` = the stored file loaded again with every triangle
  meshes(): readonly SessionMesh[]; // for the picking and selection look
  hiddenGeometries(): BufferGeometry[]; // per mesh: its hidden triangles, to draw green
  geometryVersion(): number; // changes whenever geometry or visibility did: cached picking renders are stale
  dispose(): void;
}

interface RunningTransform {
  targets: TransformTarget[];
  start: StartCopy;
  pivot: Vector3;
}

interface MeshSwap {
  sm: SessionMesh;
  before: EditableMesh;
  after: EditableMesh;
  afterFromBefore: Int32Array; // triangle of `before` behind each triangle of `after`
  beforeFromAfter: Int32Array; // the inverse, -1 where the triangle was removed
}

const sameFloats = (a: Float32Array | undefined, b: Float32Array | undefined): boolean => {
  if (!a || !b) return a === b;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
};

const bytesOfCopy = (copy: StartCopy): number =>
  [...copy.position, ...copy.normal, ...copy.tangent].reduce((sum, array) => sum + (array?.byteLength ?? 0), 0);

function bytesOfMesh(mesh: EditableMesh): number {
  let bytes = mesh.index.byteLength + mesh.hidden.byteLength + mesh.weldId.byteLength + mesh.elementOfTriangle.byteLength + mesh.elementOfVertex.byteLength;
  for (const { array } of mesh.attributes.values()) bytes += array.byteLength;
  return bytes;
}

/** The mesh edit session over a loaded model (spec mesh/edit R5-R25). Edits write into the shown meshes; nothing is saved until Apply. */
export function createEditSession(asset: ModelAsset, deps: { onChange(): void }): { ok: true; value: EditSession } | { ok: false; reason: EditRefusal } {
  const refusal = checkEditable(asset);
  if (refusal) return { ok: false, reason: refusal };
  const state: SessionState = createSessionState(asset);
  let running: RunningTransform | null = null;
  let shapeSteps = 0; // applied moves and merges, net of undo

  const changed = (): void => deps.onChange();
  const selectedLocal = (): Set<number>[] => toLocalSets(state, state.selection);
  const dropHiddenFromSelection = (): void => {
    const hidden = hiddenGlobalIds(state);
    for (const id of state.selection) if (hidden.has(id)) state.selection.delete(id);
  };
  const record = (entry: HistoryEntry, shape: boolean): void => {
    if (!shape) return state.history.push(entry);
    shapeSteps += 1;
    state.history.push({
      bytes: entry.bytes,
      undo: () => {
        shapeSteps -= 1;
        entry.undo();
      },
      redo: () => {
        shapeSteps += 1;
        entry.redo();
      },
    });
  };
  const meshOf = (target: TransformTarget): SessionMesh => state.meshes.find((sm) => sm.mesh === target.mesh)!;

  function cancelRunning(): boolean {
    if (!running) return false;
    restoreStart(running.targets, running.start);
    running.targets.forEach((target) => touchGeometry(state, meshOf(target)));
    running = null;
    return true;
  }

  function setHidden(elements: readonly number[], hidden: boolean): void {
    const cancelled = cancelRunning();
    const sets = toLocalSets(state, elements);
    const changes: { sm: SessionMesh; triangles: number[] }[] = [];
    state.meshes.forEach((sm, i) => {
      if (sets[i]!.size === 0) return;
      const triangles = setElementsHidden(sm.mesh, sets[i]!, hidden);
      if (triangles.length > 0) changes.push({ sm, triangles });
    });
    if (changes.length === 0) {
      if (cancelled) changed();
      return;
    }
    const flip = (value: number): void => {
      for (const { sm, triangles } of changes) {
        for (const t of triangles) sm.mesh.hidden[t] = value;
        rebuildDisplay(state, sm);
      }
      dropHiddenFromSelection();
    };
    for (const { sm } of changes) rebuildDisplay(state, sm);
    dropHiddenFromSelection();
    const flag = hidden ? 1 : 0;
    record({ bytes: changes.reduce((sum, c) => sum + c.triangles.length * 8, 0), undo: () => flip(1 - flag), redo: () => flip(flag) }, false);
    changed();
  }

  function swapMeshes(swaps: readonly MeshSwap[], direction: 'forward' | 'back'): void {
    const local = selectedLocal();
    const remapped = state.meshes.map((sm, i) => {
      const swap = swaps.find((s) => s.sm === sm);
      if (!swap) return local[i]!;
      const from = direction === 'forward' ? swap.before : swap.after;
      const to = direction === 'forward' ? swap.after : swap.before;
      return remapSelection(from, to, direction === 'forward' ? swap.afterFromBefore : swap.beforeFromAfter, local[i]!);
    });
    for (const swap of swaps) {
      swap.sm.mesh = direction === 'forward' ? swap.after : swap.before;
      rebuildDisplay(state, swap.sm);
    }
    state.selection = toGlobalIds(state, remapped);
    dropHiddenFromSelection();
  }

  const session: EditSession = {
    selection: () => state.selection,
    select(op, elements) {
      const known = toGlobalIds(state, toLocalSets(state, elements));
      const hidden = hiddenGlobalIds(state);
      const usable = op === 'remove' ? [...known] : [...known].filter((id) => !hidden.has(id));
      state.selection = changeSelection(state.selection, op, usable);
      changed();
    },
    elementCount: () => totalElements(state),
    isHidden: (element) => hiddenGlobalIds(state).has(element),
    hide: (elements) => setHidden(elements, true),
    showAll: () => setHidden([...hiddenGlobalIds(state)], false),
    toggleHidden(element) {
      if (hiddenGlobalIds(state).has(element)) setHidden([element], false);
      else setHidden(state.selection.has(element) ? [...state.selection] : [element], true);
    },

    pivot() {
      if (running) return running.pivot.clone();
      return computePivot(selectTargets(state.meshes.map((sm) => ({ mesh: sm.mesh, world: worldOf(sm) })), selectedLocal()));
    },
    isTransforming: () => running !== null,
    beginTransform() {
      cancelRunning();
      const targets = selectTargets(state.meshes.map((sm) => ({ mesh: sm.mesh, world: worldOf(sm) })), selectedLocal());
      const pivot = computePivot(targets);
      if (!pivot) return;
      running = { targets, start: captureStart(targets), pivot };
    },
    previewTransform(delta) {
      if (!running) return;
      transformFromStart(running.targets, running.start, delta);
      running.targets.forEach((target) => touchGeometry(state, meshOf(target)));
      changed();
    },
    commitTransform() {
      if (!running) return;
      const { targets, start } = running;
      running = null;
      const end = captureStart(targets);
      const moved = targets.some((_, i) => !sameFloats(start.position[i], end.position[i]));
      if (!moved) return changed();
      const write = (copy: StartCopy): void => {
        restoreStart(targets, copy);
        targets.forEach((target) => touchGeometry(state, meshOf(target)));
      };
      record({ bytes: bytesOfCopy(start) + bytesOfCopy(end), undo: () => write(start), redo: () => write(end) }, true);
      changed();
    },
    cancelTransform() {
      if (cancelRunning()) changed();
    },

    merge(distance) {
      cancelRunning();
      const local = selectedLocal();
      const everything = state.selection.size === 0;
      const report: MergeReport = { weldedPositions: 0, mergedVertices: 0, keptAsSeams: 0, removedTriangles: 0 };
      const swaps: MeshSwap[] = [];
      for (let i = 0; i < state.meshes.length; i += 1) {
        const sm = state.meshes[i]!;
        if (!everything && local[i]!.size === 0) continue;
        const outcome = weldByDistance(sm.mesh, everything ? 'all-visible' : local[i]!, distance);
        if (!outcome.ok) return outcome;
        report.weldedPositions += outcome.report.weldedPositions;
        report.mergedVertices += outcome.report.mergedVertices;
        report.keptAsSeams += outcome.report.keptAsSeams;
        report.removedTriangles += outcome.report.removedTriangles;
        if (outcome.mesh === sm.mesh) continue;
        const beforeFromAfter = new Int32Array(sm.mesh.index.length / 3).fill(-1);
        outcome.keptTriangles.forEach((old, next) => {
          beforeFromAfter[old] = next;
        });
        swaps.push({ sm, before: sm.mesh, after: outcome.mesh, afterFromBefore: outcome.keptTriangles, beforeFromAfter });
      }
      if (swaps.length > 0) {
        swapMeshes(swaps, 'forward');
        const bytes = swaps.reduce((sum, s) => sum + bytesOfMesh(s.before) + bytesOfMesh(s.after), 0);
        record({ bytes, undo: () => swapMeshes(swaps, 'back'), redo: () => swapMeshes(swaps, 'forward') }, true);
      }
      changed();
      return { ok: true, report };
    },

    undo() {
      cancelRunning();
      if (state.history.undo()) changed();
    },
    redo() {
      cancelRunning();
      if (state.history.redo()) changed();
    },
    canUndo: () => state.history.canUndo(),
    canRedo: () => state.history.canRedo(),
    changesShape: () => shapeSteps > 0,
    changesHiddenSet: () => state.meshes.some((sm) => sm.mesh.hidden.length !== sm.baselineHidden.length || sm.mesh.hidden.some((flag, t) => flag !== sm.baselineHidden[t])),
    hasChanges: () => session.changesShape() || session.changesHiddenSet(),
    buildEditedScene: (scratch) => buildEditedScene(scratch, state.meshes),
    meshes: () => state.meshes,
    hiddenGeometries: () => state.meshes.map((sm) => sm.hiddenShown),
    geometryVersion: () => state.geometryVersion,
    dispose() {
      running = null;
      disposeSessionState(state);
    },
  };
  return { ok: true, value: session };
}

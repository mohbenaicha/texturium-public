import { BufferAttribute, BufferGeometry, Matrix4, type SkinnedMesh } from 'three';
import { createEditHistory, type EditHistory } from '../model/editHistory';
import { makeEditableMesh, type EditableMesh } from '../model/editableMesh';
import { buildElementOffsets, splitElementId } from '../model/elementIds';
import { hiddenElementsOf, splitIndexByVisibility } from '../model/hiddenElements';
import type { ModelAsset, ModelMeshRecord } from '../../viewport/loadModelAsset';

export const MAX_EDITABLE_TRIANGLES = 2_000_000;

export type EditRefusal = 'skinned' | 'morph' | 'no-mesh' | 'too-large';

/** One shown mesh while it is being edited: the editable arrays and the geometries that draw them. */
export interface SessionMesh {
  record: ModelMeshRecord;
  original: BufferGeometry; // what the mesh drew before the session, given back when it ends
  mesh: EditableMesh;
  buffers: Map<string, BufferAttribute>; // views of mesh.attributes, shared by both geometries
  shown: BufferGeometry; // the visible triangles: what the mesh draws
  hiddenShown: BufferGeometry; // the hidden triangles: drawn green by the selection look
  baselineHidden: Uint8Array; // the flags the model had when the session began
}

export interface SessionState {
  asset: ModelAsset;
  meshes: SessionMesh[];
  selection: Set<number>; // global element ids
  history: EditHistory;
  geometryVersion: number; // grows with every change a picking cache must notice
  hiddenCache: Set<number> | null;
}

/** R1: why this model cannot be edited, or null. */
export function checkEditable(asset: Pick<ModelAsset, 'meshes'>): EditRefusal | null {
  if (asset.meshes.length === 0) return 'no-mesh';
  let triangles = 0;
  for (const { mesh, full } of asset.meshes) {
    if ((mesh as SkinnedMesh).isSkinnedMesh) return 'skinned';
    if (Object.keys(full.morphAttributes).length > 0 || (mesh.morphTargetInfluences?.length ?? 0) > 0) return 'morph';
    triangles += (full.index ? full.index.count : full.getAttribute('position').count) / 3;
  }
  return triangles > MAX_EDITABLE_TRIANGLES ? 'too-large' : null;
}

function buildDisplay(sm: SessionMesh): void {
  const { visible, hidden } = splitIndexByVisibility(sm.mesh);
  sm.buffers = new Map([...sm.mesh.attributes].map(([name, { array, itemSize }]) => [name, new BufferAttribute(array, itemSize)]));
  sm.shown = new BufferGeometry();
  sm.hiddenShown = new BufferGeometry();
  for (const [name, buffer] of sm.buffers) {
    sm.shown.setAttribute(name, buffer);
    sm.hiddenShown.setAttribute(name, buffer);
  }
  sm.shown.setIndex(new BufferAttribute(visible, 1));
  sm.hiddenShown.setIndex(new BufferAttribute(hidden, 1));
  sm.record.mesh.geometry = sm.shown;
}

/** Draws `sm.mesh` again from scratch: after the index or the arrays changed. */
export function rebuildDisplay(state: SessionState, sm: SessionMesh): void {
  sm.shown.dispose();
  sm.hiddenShown.dispose();
  buildDisplay(sm);
  noteGeometryChanged(state);
}

/** After positions, normals or tangents were written in place. */
export function touchGeometry(state: SessionState, sm: SessionMesh): void {
  for (const name of ['position', 'normal', 'tangent']) {
    const buffer = sm.buffers.get(name);
    if (buffer) buffer.needsUpdate = true;
  }
  for (const geometry of [sm.shown, sm.hiddenShown]) {
    geometry.boundingSphere = null;
    geometry.boundingBox = null;
  }
  noteGeometryChanged(state);
}

export function noteGeometryChanged(state: SessionState): void {
  state.geometryVersion += 1;
  state.hiddenCache = null;
}

export function createSessionState(asset: ModelAsset): SessionState {
  const meshes = asset.meshes.map((record): SessionMesh => {
    const flags = record.hidden?.slice();
    const mesh = makeEditableMesh(record.full, record.ordinal, flags, asset.bounds.radius);
    const sm = { record, original: record.mesh.geometry, mesh, baselineHidden: mesh.hidden.slice() } as SessionMesh;
    buildDisplay(sm);
    return sm;
  });
  return { asset, meshes, selection: new Set(), history: createEditHistory(), geometryVersion: 0, hiddenCache: null };
}

export function disposeSessionState(state: SessionState): void {
  for (const sm of state.meshes) {
    sm.record.mesh.geometry = sm.original;
    sm.shown.dispose();
    sm.hiddenShown.dispose();
  }
}

export const elementOffsets = (state: SessionState): number[] => buildElementOffsets(state.meshes.map((sm) => sm.mesh));

export function totalElements(state: SessionState): number {
  return state.meshes.reduce((sum, sm) => sum + sm.mesh.elementCount, 0);
}

/** Global ids -> one set of local element ids per mesh; ids that name no element are dropped. */
export function toLocalSets(state: SessionState, ids: Iterable<number>): Set<number>[] {
  const offsets = elementOffsets(state);
  const sets = state.meshes.map(() => new Set<number>());
  const total = totalElements(state);
  for (const id of ids) {
    if (!Number.isInteger(id) || id < 1 || id > total) continue;
    const { mesh, local } = splitElementId(id, offsets);
    sets[mesh]!.add(local);
  }
  return sets;
}

export function toGlobalIds(state: SessionState, local: readonly ReadonlySet<number>[]): Set<number> {
  const offsets = elementOffsets(state);
  const ids = new Set<number>();
  local.forEach((set, mesh) => set.forEach((element) => ids.add(offsets[mesh]! + element)));
  return ids;
}

export function hiddenGlobalIds(state: SessionState): Set<number> {
  if (!state.hiddenCache) state.hiddenCache = toGlobalIds(state, state.meshes.map((sm) => hiddenElementsOf(sm.mesh)));
  return state.hiddenCache;
}

/** The mesh node's world matrix right now (the model may sit under moved parents). */
export function worldOf(sm: SessionMesh): Matrix4 {
  sm.record.mesh.updateWorldMatrix(true, false);
  return sm.record.mesh.matrixWorld.clone();
}

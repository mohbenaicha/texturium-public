import type { StoreApi } from 'zustand';
import type { Viewport } from '../../viewport';
import type { ModelAsset } from '../../viewport/loadModelAsset';
import type { TransformAxis } from '../model/keyboardTransform';
import { describeMerge } from '../model/weldByDistance';
import type { MeshEditState } from '../meshEditStore';
import { createAxisGuide } from './axisGuide';
import { bindViewportInput } from './bindViewportInput';
import { createEditSession, type EditSession, type MergeResult } from './editCommands';
import { createElementIdTarget } from './elementIdTarget';
import { createGizmoPivot } from './gizmoPivot';
import { createSelectionLook } from './selectionLook';
import type { EditRefusal } from './sessionState';

export type MeshEditViewport = Pick<
  Viewport,
  'renderer' | 'scene' | 'camera' | 'handle' | 'invalidate' | 'setOverlayPass' | 'setCameraControlsEnabled' | 'refreshModelGeometry' | 'lockModelGeometry' | 'on'
>;

export interface RunningMeshEdit {
  session: EditSession;
  merge(distance: number): MergeResult; // also puts the report or the refusal in the store's notice (R19, R21)
  setTool(tool: 'box' | 'lasso'): void;
  setGizmo(operation: 'move' | 'rotate' | 'scale'): void;
  dispose(): void; // gives the meshes their old geometry back and removes everything the mode added
}

/** Opens the mesh edit mode over the shown model: the session, the picking pass, the selection look, the gizmo and the input binding (spec mesh/edit R2-R23). */
export function startMeshEdit(viewport: MeshEditViewport, asset: ModelAsset, store: StoreApi<MeshEditState>): { ok: true; value: RunningMeshEdit } | { ok: false; reason: EditRefusal } {
  store.getState().reset();
  const refresh: { current: () => void } = { current: () => undefined };
  viewport.lockModelGeometry(true); // R2 keeps the corner gear live: auto smooth waits for the mode to end instead of swapping the geometry it edits
  const created = createEditSession(asset, { onChange: () => refresh.current() });
  if (!created.ok) {
    viewport.lockModelGeometry(false);
    return created;
  }
  const session = created.value;
  const canvas = viewport.handle.canvasElement;
  const camera = (): typeof viewport.camera => viewport.camera;

  const idTarget = createElementIdTarget({ renderer: viewport.renderer, canvas, camera, session });
  const look = createSelectionLook({ renderer: viewport.renderer, session, idTarget });
  const gizmo = createGizmoPivot({ scene: viewport.scene, camera, canvas, session, setCameraEnabled: viewport.setCameraControlsEnabled, invalidate: viewport.invalidate });
  const detachInput = bindViewportInput({ canvas, camera, session, idTarget, gizmo, store, invalidate: viewport.invalidate });
  let shown = session.meshes().map((sm) => sm.shown);

  refresh.current = () => {
    const now = session.meshes().map((sm) => sm.shown);
    if (now.length !== shown.length || now.some((geometry, i) => geometry !== shown[i])) {
      shown = now;
      viewport.refreshModelGeometry(); // the wireframe overlay draws the geometry the mesh had when it was made
    }
    look.update();
    gizmo.sync(store.getState().transform.phase === 'idle');
    store.getState().setCounts({ selected: session.selection().size, canUndo: session.canUndo(), canRedo: session.canRedo(), hasChanges: session.hasChanges() });
    viewport.invalidate();
  };

  const axisGuide = createAxisGuide({ scene: viewport.scene, invalidate: viewport.invalidate });
  const axisOf = (transform: MeshEditState['transform']): TransformAxis => (transform.phase === 'idle' ? null : transform.axis);
  const stopTransformWatch = store.subscribe((state, previous) => {
    if (state.transform.phase !== previous.transform.phase && (state.transform.phase === 'idle' || previous.transform.phase === 'idle')) gizmo.sync(state.transform.phase === 'idle');
    if (axisOf(state.transform) !== axisOf(previous.transform)) axisGuide.update(axisOf(state.transform), session.pivot());
  });
  const stopProjectionWatch = viewport.on('projection-changed', () => gizmo.sync(store.getState().transform.phase === 'idle'));
  viewport.setOverlayPass(look.drawOutline);
  viewport.refreshModelGeometry();
  refresh.current();

  return {
    ok: true,
    value: {
      session,
      merge(distance) {
        const result = session.merge(distance);
        store.getState().setNotice(
          result.ok ? { kind: 'info', text: describeMerge(result.report) } : { kind: 'error', text: 'The merge would leave a part without triangles, so nothing was changed.' },
        );
        return result;
      },
      setTool: (tool) => store.getState().setTool(tool),
      setGizmo(operation) {
        store.getState().setGizmo(operation);
        gizmo.setOperation(operation);
      },
      dispose() {
        stopTransformWatch();
        stopProjectionWatch();
        detachInput();
        viewport.setOverlayPass(null);
        gizmo.dispose();
        axisGuide.dispose();
        look.dispose();
        idTarget.dispose();
        session.dispose();
        viewport.refreshModelGeometry();
        viewport.lockModelGeometry(false);
        store.getState().reset();
        viewport.invalidate();
      },
    },
  };
}

import { Matrix4, Object3D, Vector3, type Camera, type Scene } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { TransformOperation } from '../model/keyboardTransform';
import type { EditSession } from './editCommands';

export interface GizmoPivot {
  setOperation(operation: TransformOperation): void;
  sync(interactive?: boolean): void; // after any change of the session or the camera: shows the gizmo at the pivot of the selection, or hides it; while `interactive` is false (a keyboard transform runs, R15) it is drawn but takes no input
  isHot(): boolean; // the pointer is over a handle or a handle is being dragged: a left press belongs to the gizmo
  dispose(): void;
}

interface GizmoPivotOptions {
  scene: Scene;
  camera: () => Camera;
  canvas: HTMLCanvasElement;
  session: Pick<EditSession, 'pivot' | 'isTransforming' | 'beginTransform' | 'previewTransform' | 'commitTransform' | 'selection'>;
  setCameraEnabled(enabled: boolean): void;
  invalidate(): void;
  size?: number;
}

const MODE_OF = { move: 'translate', rotate: 'rotate', scale: 'scale' } as const;

function aboutPivot(pivot: Vector3, operation: Matrix4): Matrix4 {
  return new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(operation).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

/** R14: a three.js transform gizmo on an empty object placed at the selection's pivot; each drag becomes one session transform. */
export function createGizmoPivot({ scene, camera, canvas, session, setCameraEnabled, invalidate, size = 0.9 }: GizmoPivotOptions): GizmoPivot {
  const target = new Object3D();
  const controls = new TransformControls(camera(), canvas);
  controls.setSpace('world');
  controls.setSize(size);
  let operation: TransformOperation = 'move';
  let origin = new Vector3();
  const helper = controls.getHelper();
  scene.add(target, helper);
  helper.visible = false;
  controls.enabled = false;

  const resetTarget = (): void => {
    const pivot = session.pivot();
    if (pivot) target.position.copy(pivot);
    target.quaternion.identity();
    target.scale.set(1, 1, 1);
    target.updateMatrixWorld();
  };

  const deltaOf = (): Matrix4 => {
    if (operation === 'move') return new Matrix4().makeTranslation(target.position.x - origin.x, target.position.y - origin.y, target.position.z - origin.z);
    if (operation === 'rotate') return aboutPivot(origin, new Matrix4().makeRotationFromQuaternion(target.quaternion));
    return aboutPivot(origin, new Matrix4().makeScale(target.scale.x, target.scale.y, target.scale.z));
  };

  controls.addEventListener('dragging-changed', (event) => {
    const dragging = (event as unknown as { value: boolean }).value;
    setCameraEnabled(!dragging);
    if (dragging) {
      origin = target.position.clone();
      session.beginTransform();
    } else if (session.isTransforming()) {
      session.commitTransform();
      resetTarget();
    }
    invalidate();
  });
  controls.addEventListener('objectChange', () => {
    if (session.isTransforming()) session.previewTransform(deltaOf());
  });
  controls.addEventListener('change', invalidate);

  return {
    setOperation(next) {
      operation = next;
      controls.setMode(MODE_OF[next]);
      invalidate();
    },
    sync(interactive = true) {
      controls.camera = camera();
      const show = session.selection().size > 0;
      if (show && !controls.dragging) {
        controls.attach(target);
        resetTarget();
      } else if (!show) {
        controls.detach();
      }
      controls.enabled = show && interactive;
      helper.visible = show;
      invalidate();
    },
    isHot: () => controls.enabled && (controls.axis !== null || controls.dragging),
    dispose() {
      controls.detach();
      controls.dispose();
      helper.removeFromParent();
      target.removeFromParent();
      setCameraEnabled(true);
    },
  };
}

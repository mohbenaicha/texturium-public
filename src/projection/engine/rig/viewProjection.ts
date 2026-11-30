import { Camera, Matrix4, OrthographicCamera, Quaternion, Vector3 } from 'three';
import type { FractionRect } from '../capture/layout/layoutTypes';
import type { CandidateCamera, RigCameraRecord, ViewReliefRecord } from './rigTypes';

// The one mapping between a view, a world point and the view's image. Its GLSL twin is reproject/shaders/viewProjection.glsl.

// A view in world space: unit axes, half the side of the square it sees and its depth range. The two relief numbers are zero
// for an orthographic view.
export interface ViewBasisSnapshot extends ViewReliefRecord {
  position: Vector3;
  right: Vector3;
  up: Vector3;
  forward: Vector3;
  half: number;
  near: number;
  far: number;
}

const WHOLE_SQUARE: FractionRect = { x: 0, y: 0, w: 1, h: 1 };

// Straight up or down, world Y is parallel to the view, so the image up axis is taken from Z instead.
export function computeViewUpHint(elevationDeg: number): Vector3 {
  return Math.abs(elevationDeg) > 80 ? new Vector3(0, 0, elevationDeg > 0 ? -1 : 1) : new Vector3(0, 1, 0);
}

// How much of its half width a view's square spans at a depth along its axis: 1 for an orthographic view, less than 1 behind
// the plane of a relief view.
export function computeLateralScaleAtDepth({ planeDistance, shrinkPerUnit }: ViewReliefRecord, depth: number): number {
  return 1 - shrinkPerUnit * (depth - planeDistance);
}

// A relief view's projection: x and y over half and over the lateral scale, depth near..far to -1..1. The window is NDC.
function setReliefProjection(camera: Camera, half: number, near: number, far: number, relief: ViewReliefRecord, window: FractionRect): void {
  const { planeDistance: plane, shrinkPerUnit: shrink } = relief;
  const nearScale = computeLateralScaleAtDepth(relief, near);
  const farScale = computeLateralScaleAtDepth(relief, far);
  const a = -(nearScale + farScale) / (far - near);
  const b = -nearScale + a * near;
  const centreX = 2 * (window.x + window.w / 2) - 1;
  const centreY = 1 - 2 * (window.y + window.h / 2);
  const w = 1 + shrink * plane;
  camera.projectionMatrix.set(
    1 / half / window.w, 0, (-centreX * shrink) / window.w, (-centreX * w) / window.w,
    0, 1 / half / window.h, (-centreY * shrink) / window.h, (-centreY * w) / window.h,
    0, 0, a, b,
    0, 0, shrink, w,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function aimAtRecordTarget(camera: Camera, record: RigCameraRecord): void {
  camera.up.copy(record.up ? new Vector3().fromArray(record.up) : computeViewUpHint(record.elevationDeg)); // custom-cameras R9
  camera.position.fromArray(record.position);
  camera.lookAt(new Vector3().fromArray(record.target));
  camera.updateMatrixWorld(true);
}

// Rebuilds the three.js camera of a stored camera record: orthographic, or a plain camera with the relief projection. With a
// window (fractions of the square frustum, origin top-left) the camera sees only that part of the square, at the same scale.
export function createViewCamera(record: RigCameraRecord, window: FractionRect = WHOLE_SQUARE): Camera {
  const { left, right, top, bottom, near, far } = record.frustum;
  if (record.relief) {
    const camera = new Camera();
    aimAtRecordTarget(camera, record);
    setReliefProjection(camera, right, near, far, record.relief, window);
    return camera;
  }
  const width = right - left;
  const height = top - bottom;
  const camera = new OrthographicCamera(
    left + window.x * width,
    left + (window.x + window.w) * width,
    top - window.y * height,
    top - (window.y + window.h) * height,
    near,
    far,
  );
  aimAtRecordTarget(camera, record);
  return camera;
}

// The three.js camera of a candidate: a square frustum looking along -direction.
export function createCandidateViewCamera(candidate: CandidateCamera): Camera {
  const { half, near, far, relief } = candidate;
  const camera = relief ? new Camera() : new OrthographicCamera(-half, half, half, -half, near, far);
  camera.position.copy(candidate.position);
  camera.quaternion.copy(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(candidate.right, candidate.up, candidate.direction)));
  camera.updateMatrixWorld(true);
  if (relief) setReliefProjection(camera, half, near, far, relief, WHOLE_SQUARE);
  return camera;
}

export function readViewBasis(record: RigCameraRecord): ViewBasisSnapshot {
  const camera = createViewCamera(record);
  const axis = (column: number): Vector3 => new Vector3().setFromMatrixColumn(camera.matrixWorld, column).normalize();
  const { right: half, near, far } = record.frustum;
  const { planeDistance, shrinkPerUnit } = record.relief ?? { planeDistance: 0, shrinkPerUnit: 0 };
  return { position: camera.position.clone(), right: axis(0), up: axis(1), forward: axis(2).negate(), half, near, far, planeDistance, shrinkPerUnit };
}

export function computeLateralScale(basis: ViewBasisSnapshot, point: Vector3): number {
  return computeLateralScaleAtDepth(basis, point.clone().sub(basis.position).dot(basis.forward));
}

// What the view ray depends on.
export type ViewRaySource = Pick<ViewBasisSnapshot, 'position' | 'forward' | 'planeDistance' | 'shrinkPerUnit'>;

// The unit direction in which the view looks at a world point: the axis itself, or away from the one point behind the model.
// Written into `out`, so a loop over faces allocates nothing.
export function computeViewRay(view: ViewRaySource, point: Vector3, out: Vector3 = new Vector3()): Vector3 {
  if (view.shrinkPerUnit === 0) return out.copy(view.forward);
  out.copy(point).sub(view.position);
  const depth = out.dot(view.forward);
  out.addScaledVector(view.forward, -depth); // what is left is the offset from the axis
  return out.multiplyScalar(-view.shrinkPerUnit / computeLateralScaleAtDepth(view, depth)).add(view.forward).normalize();
}

// Where a world point falls in the view's image: -1 to 1 inside the view, y upward.
export function projectToViewImage(basis: ViewBasisSnapshot, point: Vector3): { x: number; y: number } {
  const rel = point.clone().sub(basis.position);
  const half = basis.half * computeLateralScaleAtDepth(basis, rel.dot(basis.forward));
  return { x: rel.dot(basis.right) / half, y: rel.dot(basis.up) / half };
}

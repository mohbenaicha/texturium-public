import { MathUtils, Vector3, type OrthographicCamera } from 'three';
import type { UserCameraRecord } from '../../generation';

// custom-cameras R17, R18: the square guide of camera placement and the camera record of what it shows.

const GUIDE_SHARE = 0.7; // of the viewport's smaller side

export const computeGuideSide = (widthPx: number, heightPx: number): number => GUIDE_SHARE * Math.min(widthPx, heightPx);

export interface PlacedView {
  camera: OrthographicCamera; // the viewport's, looking at `target`, with its world matrix up to date
  target: Vector3; // the orbit target: the centre of the screen and so of the guide
  widthPx: number; // of the viewport
  heightPx: number;
}

export function readPlacedCamera({ camera, target, widthPx, heightPx }: PlacedView, bounds: { center: Vector3; radius: number }): UserCameraRecord {
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const backward = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2); // from the target to the camera
  const halfHeight = (camera.top - camera.bottom) / camera.zoom / 2;
  const offset = target.clone().sub(bounds.center);
  return {
    azimuthDeg: MathUtils.radToDeg(Math.atan2(-right.z, right.x)), // from the right axis, which stays defined at the poles
    elevationDeg: MathUtils.radToDeg(Math.asin(MathUtils.clamp(backward.y, -1, 1))),
    halfInRadii: (halfHeight * (computeGuideSide(widthPx, heightPx) / heightPx)) / bounds.radius,
    rightInRadii: offset.dot(right) / bounds.radius,
    upInRadii: offset.dot(up) / bounds.radius,
  };
}

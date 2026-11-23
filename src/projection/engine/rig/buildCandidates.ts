import { Matrix4, Vector3 } from 'three';
import type { CandidateCamera } from './rigTypes';

const DEGREES_TO_RADIANS = Math.PI / 180;
const CORE_VIEWS: ReadonlyArray<readonly [number, number, string]> = [
  [0, 0, 'Front'],
  [90, 0, 'Right'],
  [180, 0, 'Back'],
  [270, 0, 'Left'],
  [0, 90, 'Top'],
  [0, -90, 'Bottom'],
];

export function createCandidate(
  center: Vector3,
  radius: number,
  azimuthDeg: number,
  elevationDeg: number,
  name: string,
  layerIndex?: number,
): CandidateCamera {
  const azimuth = azimuthDeg * DEGREES_TO_RADIANS;
  const elevation = elevationDeg * DEGREES_TO_RADIANS;
  const direction = new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  ).normalize();
  // Straight up or down, world Y is parallel to the view, so the image up axis is taken from Z instead.
  const upHint = Math.abs(elevationDeg) > 80 ? new Vector3(0, 0, elevationDeg > 0 ? -1 : 1) : new Vector3(0, 1, 0);
  const distance = radius * 3;
  const position = center.clone().addScaledVector(direction, distance);
  const axes = new Matrix4().lookAt(position, center, upHint);
  return {
    name,
    role: layerIndex === undefined ? 'aux' : 'core',
    ...(layerIndex === undefined ? {} : { layerIndex }),
    azimuthDeg,
    elevationDeg,
    position,
    target: center.clone(),
    direction,
    right: new Vector3().setFromMatrixColumn(axes, 0).normalize(),
    up: new Vector3().setFromMatrixColumn(axes, 1).normalize(),
    half: radius * 1.02,
    near: distance - radius * 1.1,
    far: distance + radius * 1.1,
  };
}

// R4, R5: the six core views, then 24 ring views at +-20 degrees every 30. extraCandidates adds the steeper rings.
export function buildCandidates(bounds: { center: Vector3; radius: number }, extraCandidates: boolean): CandidateCamera[] {
  const { center, radius } = bounds;
  const list = CORE_VIEWS.map(([azimuth, elevation, name], layer) =>
    createCandidate(center, radius, azimuth, elevation, name, layer),
  );
  const addRing = (elevation: number, stepDegrees: number): void => {
    for (let azimuth = 0; azimuth < 360; azimuth += stepDegrees) {
      list.push(createCandidate(center, radius, azimuth, elevation, `Ring ${azimuth}/${elevation}`));
    }
  };
  addRing(20, 30);
  addRing(-20, 30);
  if (extraCandidates) {
    addRing(45, 30);
    addRing(-45, 30);
    addRing(65, 60);
    addRing(-65, 60);
  }
  return list;
}

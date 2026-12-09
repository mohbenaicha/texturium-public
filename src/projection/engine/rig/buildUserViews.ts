import { Vector3 } from 'three';
import { createCandidate } from './buildCandidates';
import type { CandidateCamera, UserViewRecord } from './rigTypes';

// custom-cameras R8, R9: the six core candidates of a selection that has user views.

const DEGREES_TO_RADIANS = Math.PI / 180;
const CORE_SLOTS = 6;

// The orbit viewport's up for the direction: the elevation derivative of the direction, so it holds right up to the poles.
function computeOrbitUp({ azimuthDeg, elevationDeg }: UserViewRecord): Vector3 {
  const azimuth = azimuthDeg * DEGREES_TO_RADIANS;
  const elevation = elevationDeg * DEGREES_TO_RADIANS;
  return new Vector3(-Math.sin(elevation) * Math.sin(azimuth), Math.cos(elevation), -Math.sin(elevation) * Math.cos(azimuth));
}

// One slot: the canonical candidate of the direction, slid in its image plane onto the framed square.
function buildSlot(bounds: { center: Vector3; radius: number }, view: UserViewRecord, slot: number, name: string): CandidateCamera {
  const { center, radius } = bounds;
  const aimed = createCandidate(center, radius, view.azimuthDeg, view.elevationDeg, name, slot, computeOrbitUp(view));
  const shift = aimed.right.clone().multiplyScalar(view.rightInRadii * radius).addScaledVector(aimed.up, view.upInRadii * radius);
  return { ...aimed, position: aimed.position.clone().add(shift), target: aimed.target.clone().add(shift), half: view.halfInRadii * radius, framed: true, recordsUp: true };
}

// View i is core slot i. A slot no view fills repeats view 1 under its own layer index, which the stored set requires; it is never enabled.
export function buildUserViews(bounds: { center: Vector3; radius: number }, views: readonly UserViewRecord[]): CandidateCamera[] {
  return Array.from({ length: CORE_SLOTS }, (_, slot) => {
    const view = views[slot];
    return buildSlot(bounds, view ?? views[0]!, slot, view ? `Camera ${slot + 1}` : 'Unused');
  });
}

import type { BufferGeometry } from 'three';
import { computeDepthRange } from '../capture/computeDepthRange';
import type { CandidateCamera, ViewReliefRecord } from './rigTypes';
import { computeLateralScaleAtDepth } from './viewProjection';

// Bas-relief views (specs/projection/bas-relief): the code flag and the fit of the two relief numbers to the model.

// R1: off by default and exposed nowhere; only chooseCameras reads it.
export const RELIEF_VIEWS: { readonly enabled: boolean; readonly depthMultiple: number } = { enabled: false, depthMultiple: 2 };

const MIN_DEPTH_MULTIPLE = 4 / 3; // below it the far side of the model is magnified more than four times
const MIN_DEPTH_RADIUS_RATIO = 0.05;
const DEPTH_MARGIN = 0.02;
const CONVERGENCE_MARGIN = 1.04;

export interface ReliefFitRecord extends ViewReliefRecord {
  near: number;
  far: number;
}

export function isUsableDepthMultiple(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_DEPTH_MULTIPLE;
}

// R3: `depthRange` is the nearest and farthest vertex depth along the view. The radius floors the convergence length, so a
// shallow view does not get grazing rays.
export function computeReliefFit(depthRange: { near: number; far: number }, radius: number, depthMultiple: number): ReliefFitRecord {
  const depth = Math.max(depthRange.far - depthRange.near, MIN_DEPTH_RADIUS_RATIO * radius);
  const near = depthRange.near - DEPTH_MARGIN * depth;
  return {
    planeDistance: near,
    shrinkPerUnit: 1 / (depthMultiple * CONVERGENCE_MARGIN * Math.max(depth, radius)),
    near,
    far: Math.max(depthRange.far, depthRange.near + depth) + DEPTH_MARGIN * depth,
  };
}

// R2-R4: the candidate with the relief values of its own view, wide enough for the far side, on the same axis. A framed view
// keeps its half (custom-cameras R10), so what is measured is what is captured.
export function applyReliefFit(candidate: CandidateCamera, geometry: BufferGeometry, radius: number, depthMultiple: number): CandidateCamera {
  const depths = computeDepthRange(geometry, { position: candidate.position.toArray(), target: candidate.target.toArray() });
  const { near, far, ...relief } = computeReliefFit(depths, radius, depthMultiple);
  return { ...candidate, relief, near, far, half: candidate.framed ? candidate.half : candidate.half / computeLateralScaleAtDepth(relief, far) };
}

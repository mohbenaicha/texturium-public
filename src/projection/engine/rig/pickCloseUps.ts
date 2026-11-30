import type { Vector3 } from 'three';

// What a window of a relief view needs to follow its own rays: the view's axes, and per seen face 1 / lateral scale.
export interface SeenFaceRaysRecord {
  inverseScale: Float32Array;
  faceNormals: Float32Array; // 3 per face of the model
  right: Vector3;
  up: Vector3;
  forward: Vector3;
  shrinkPerUnit: number;
  cutoffCosine: number; // a face counts only when it faces the ray within this
}

// What one view direction sees of the surface that is not covered yet: the faces, and where each face's centre lies off the axis (from the model's centre).
export interface DirectionSeenFaces {
  faces: Int32Array;
  u: Float32Array; // along the camera's right axis
  v: Float32Array; // along its up axis
  rays?: SeenFaceRaysRecord; // relief views only; their facing is tested per window, an orthographic view's beforehand
}

export interface CloseUpPick {
  directionIndex: number;
  centreU: number; // the window's centre, same axes as DirectionSeenFaces
  centreV: number;
  gainArea: number;
  coveredFaces: number[]; // every face of the direction inside the window, covered before or not
}

interface PickInput {
  directions: DirectionSeenFaces[];
  faceAreas: Float32Array;
  halfWindow: number; // the square window's half-width, on the plane where a relief view has its scale
  count: number;
  centresPerDirection: number;
}

// bas-relief R8: the ray at a face from the window's own axis is (forward - shrink / scale * offset); the face must face against it.
function facesWindowRay(rays: SeenFaceRaysRecord, face: number, seenIndex: number, du: number, dv: number): boolean {
  const { faceNormals, right, up, forward, shrinkPerUnit, cutoffCosine } = rays;
  const nx = faceNormals[face * 3]!;
  const ny = faceNormals[face * 3 + 1]!;
  const nz = faceNormals[face * 3 + 2]!;
  const tilt = shrinkPerUnit * rays.inverseScale[seenIndex]!;
  const across = du * (nx * right.x + ny * right.y + nz * right.z) + dv * (nx * up.x + ny * up.y + nz * up.z);
  const towards = tilt * across - (nx * forward.x + ny * forward.y + nz * forward.z);
  return towards > cutoffCosine * Math.sqrt(1 + tilt * tilt * (du * du + dv * dv));
}

// The one test of whether a window covers a seen face.
function isCoveredByWindow(view: DirectionSeenFaces, seenIndex: number, centreU: number, centreV: number, halfWindow: number): boolean {
  const du = view.u[seenIndex]! - centreU;
  const dv = view.v[seenIndex]! - centreV;
  const scale = view.rays ? view.rays.inverseScale[seenIndex]! : 1;
  if (Math.abs(du) * scale > halfWindow || Math.abs(dv) * scale > halfWindow) return false;
  return view.rays === undefined || facesWindowRay(view.rays, view.faces[seenIndex]!, seenIndex, du, dv);
}

// R56: greedy close-up picks. Each step takes the (direction, window centre) that adds the most area not covered by an earlier pick.
// The window centres tried per direction are an even spread through its still-uncovered faces, in face order.
export function pickCloseUps(input: PickInput): CloseUpPick[] {
  const { directions, faceAreas, halfWindow, count, centresPerDirection } = input;
  const covered = new Uint8Array(faceAreas.length);
  const picks: CloseUpPick[] = [];
  while (picks.length < count) {
    let best: Omit<CloseUpPick, 'coveredFaces'> | null = null;
    directions.forEach((view, directionIndex) => {
      const alive: number[] = [];
      for (let j = 0; j < view.faces.length; j += 1) if (covered[view.faces[j]!] === 0) alive.push(j);
      const stride = Math.max(1, Math.ceil(alive.length / centresPerDirection));
      for (let a = 0; a < alive.length; a += stride) {
        const centreU = view.u[alive[a]!]!;
        const centreV = view.v[alive[a]!]!;
        let gain = 0;
        for (const j of alive) {
          if (isCoveredByWindow(view, j, centreU, centreV, halfWindow)) gain += faceAreas[view.faces[j]!]!;
        }
        if (gain > (best?.gainArea ?? 0)) best = { directionIndex, centreU, centreV, gainArea: gain };
      }
    });
    if (best === null) break;
    const chosen = best as Omit<CloseUpPick, 'coveredFaces'>;
    const view = directions[chosen.directionIndex]!;
    const coveredFaces: number[] = [];
    for (let j = 0; j < view.faces.length; j += 1) {
      if (!isCoveredByWindow(view, j, chosen.centreU, chosen.centreV, halfWindow)) continue;
      covered[view.faces[j]!] = 1;
      coveredFaces.push(view.faces[j]!);
    }
    picks.push({ ...chosen, coveredFaces });
  }
  return picks;
}

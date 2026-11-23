// What one view direction sees of the surface that is not covered yet: the faces, and where each face's centre falls on the image plane (from the model's centre).
export interface DirectionSeenFaces {
  faces: Int32Array;
  u: Float32Array; // along the camera's right axis
  v: Float32Array; // along its up axis
}

export interface CloseUpPick {
  directionIndex: number;
  centreU: number; // the window's centre, same axes as DirectionSeenFaces
  centreV: number;
  gainArea: number;
}

interface PickInput {
  directions: DirectionSeenFaces[];
  faceAreas: Float32Array;
  halfWindow: number; // the square window's half-width
  count: number;
  centresPerDirection: number;
}

// R56: greedy close-up picks. Each step takes the (direction, window centre) that adds the most area not covered by an earlier pick.
// The window centres tried per direction are an even spread through its still-uncovered faces, in face order.
export function pickCloseUps(input: PickInput): CloseUpPick[] {
  const { directions, faceAreas, halfWindow, count, centresPerDirection } = input;
  const covered = new Uint8Array(faceAreas.length);
  const picks: CloseUpPick[] = [];
  while (picks.length < count) {
    let best: CloseUpPick | null = null;
    directions.forEach((view, directionIndex) => {
      const alive: number[] = [];
      for (let j = 0; j < view.faces.length; j += 1) if (covered[view.faces[j]!] === 0) alive.push(j);
      const stride = Math.max(1, Math.ceil(alive.length / centresPerDirection));
      for (let a = 0; a < alive.length; a += stride) {
        const centreU = view.u[alive[a]!]!;
        const centreV = view.v[alive[a]!]!;
        let gain = 0;
        for (const j of alive) {
          if (Math.abs(view.u[j]! - centreU) <= halfWindow && Math.abs(view.v[j]! - centreV) <= halfWindow) gain += faceAreas[view.faces[j]!]!;
        }
        if (gain > (best?.gainArea ?? 0)) best = { directionIndex, centreU, centreV, gainArea: gain };
      }
    });
    if (best === null) break;
    const { directionIndex, centreU, centreV } = best as CloseUpPick;
    const view = directions[directionIndex]!;
    for (let j = 0; j < view.faces.length; j += 1) {
      if (Math.abs(view.u[j]! - centreU) <= halfWindow && Math.abs(view.v[j]! - centreV) <= halfWindow) covered[view.faces[j]!] = 1;
    }
    picks.push(best);
  }
  return picks;
}

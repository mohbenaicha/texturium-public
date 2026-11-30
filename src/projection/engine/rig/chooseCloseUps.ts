import type { Vector3 } from 'three';
import type { Result } from '../errors';
import { buildCloseUpCamera, listViewDirections, projectSeenFaces } from './closeUpViews';
import { computeUnionAreaPct, keepFacesWithinCutoff, type FaceAreasAndNormals } from './computeFaceCoverage';
import { pickCloseUps } from './pickCloseUps';
import { CLOSE_UP_CENTRES, CLOSE_UP_DIRECTIONS, CLOSE_UP_HALF_RATIO, FACING_CUTOFF_DEGREES, type CandidateCamera } from './rigTypes';

interface CloseUpInput {
  bounds: { center: Vector3; radius: number };
  faces: FaceAreasAndNormals;
  faceCentres: Float32Array;
  baselineCoverage: Uint8Array[]; // what the enabled core views cover, one flag set per core
  maxCount: number; // min(closeUps, maxAux, 30, count rule)
  renderVisible: (cameras: CandidateCamera[]) => Result<Uint8Array[]>; // per camera: 1 for every face visible at any angle (the triangle-id render)
  fitView?: ((view: CandidateCamera) => CandidateCamera) | undefined; // bas-relief: gives each whole view its relief
}

interface CloseUpPlan {
  cameras: CandidateCamera[]; // pick order, not fitted to a silhouette
  coveragePct: number; // the cores plus the close-ups
  coverageAfterEachPct: number[]; // the same, after each pick in turn
}

// R56: the close-up views that cover most of what the core views leave, picked greedily over many view directions.
export function chooseCloseUps(input: CloseUpInput): Result<CloseUpPlan> {
  const { bounds, faces, faceCentres, baselineCoverage, maxCount, renderVisible } = input;
  if (maxCount <= 0) return { ok: true, value: { cameras: [], coveragePct: computeUnionAreaPct(baselineCoverage, faces.areas), coverageAfterEachPct: [] } };
  const covered = new Uint8Array(faces.count);
  for (const flags of baselineCoverage) for (let face = 0; face < faces.count; face += 1) if (flags[face] === 1) covered[face] = 1;
  const directions = listViewDirections(CLOSE_UP_DIRECTIONS);
  const unfitted = directions.map((direction, i) => buildCloseUpCamera(bounds, direction, 0, 0, 1, `View ${i}`));
  const wholeViews = input.fitView ? unfitted.map(input.fitView) : unfitted;
  const rendered = renderVisible(wholeViews);
  if (!rendered.ok) return rendered;
  const seenFaces = wholeViews.map((view, i) => {
    const visible = rendered.value[i]!;
    // A relief view has no single direction to test against: pickCloseUps tests its faces per window.
    const seen = view.relief ? visible : keepFacesWithinCutoff(visible, faces.normals, view.direction, FACING_CUTOFF_DEGREES);
    return projectSeenFaces(seen, covered, faceCentres, view, bounds.center, faces.normals);
  });
  const halfWindow = unfitted[0]!.half * CLOSE_UP_HALF_RATIO; // bas-relief R8: the same size, however wide a relief view started
  const picks = pickCloseUps({ directions: seenFaces, faceAreas: faces.areas, halfWindow, count: maxCount, centresPerDirection: CLOSE_UP_CENTRES });
  const cameras = picks.map((pick, i) => {
    const window = buildCloseUpCamera(bounds, directions[pick.directionIndex]!, pick.centreU, pick.centreV, CLOSE_UP_HALF_RATIO, `Close-up ${i + 1}`);
    const { relief, near, far } = wholeViews[pick.directionIndex]!;
    return relief ? { ...window, relief, near, far } : window;
  });
  const coveredByPicks = picks.map((pick) => {
    const flags = new Uint8Array(faces.count);
    for (const face of pick.coveredFaces) flags[face] = 1;
    return flags;
  });
  const coverageAfterEachPct = coveredByPicks.map((_, i) => computeUnionAreaPct([...baselineCoverage, ...coveredByPicks.slice(0, i + 1)], faces.areas));
  return { ok: true, value: { cameras, coveragePct: computeUnionAreaPct([...baselineCoverage, ...coveredByPicks], faces.areas), coverageAfterEachPct } };
}

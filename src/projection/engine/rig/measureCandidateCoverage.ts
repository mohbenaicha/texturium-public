import type { BufferGeometry, WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { computeFaceAreasAndNormals, keepFacesWithinCutoff, type FaceAreasAndNormals } from './computeFaceCoverage';
import { renderTriangleIds } from './renderTriangleIds';
import { FACING_CUTOFF_DEGREES, type CandidateCamera, type PixelBounds } from './rigTypes';

export interface CandidateCoverage {
  faces: FaceAreasAndNormals;
  coverage: Uint8Array[]; // per candidate: visible and facing within the cutoff (R6)
  visibleAnyAngle: Uint8Array[]; // per candidate: visible at any angle (diagnostic)
  silhouettes: (PixelBounds | null)[];
}

// R6: which triangles each candidate covers, from an exact triangle-id render.
export function measureCandidateCoverage(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  candidates: CandidateCamera[],
  idRenderSizePx: number,
  hooks: ProgressHooks = {},
): Result<CandidateCoverage> {
  const renders = renderTriangleIds(renderer, geometry, candidates, idRenderSizePx, hooks);
  if (!renders.ok) return renders;
  const faces = computeFaceAreasAndNormals(geometry);
  return {
    ok: true,
    value: {
      faces,
      coverage: renders.value.map((render, c) =>
        keepFacesWithinCutoff(render.visible, faces.normals, candidates[c]!.direction, FACING_CUTOFF_DEGREES),
      ),
      visibleAnyAngle: renders.value.map((render) => render.visible),
      silhouettes: renders.value.map((render) => render.bounds),
    },
  };
}

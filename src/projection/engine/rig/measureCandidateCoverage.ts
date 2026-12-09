import type { BufferGeometry, WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { computeFaceAreasAndNormals, computeFaceCentres, keepFacesFacingRays, keepFacesWithinCutoff, type FaceAreasAndNormals } from './computeFaceCoverage';
import { renderTriangleIds } from './renderTriangleIds';
import { FACING_CUTOFF_DEGREES, type CandidateCamera, type PixelBounds } from './rigTypes';

interface CandidateCoverage {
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
  const faceCentres = candidates.some((candidate) => candidate.relief) ? computeFaceCentres(geometry) : new Float32Array();
  return {
    ok: true,
    value: {
      faces,
      coverage: renders.value.map((render, c) => {
        const { position, direction, relief } = candidates[c]!;
        // bas-relief R7: a relief view has a ray per face; an orthographic one has one direction for all.
        return relief
          ? keepFacesFacingRays(render.visible, faces.normals, faceCentres, { position, forward: direction.clone().negate(), ...relief }, FACING_CUTOFF_DEGREES)
          : keepFacesWithinCutoff(render.visible, faces.normals, direction, FACING_CUTOFF_DEGREES);
      }),
      visibleAnyAngle: renders.value.map((render) => render.visible),
      silhouettes: renders.value.map((render) => render.bounds),
    },
  };
}

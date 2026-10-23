import { Vector3, WebGLRenderer } from 'three';
import { loadModel } from '../../src/projection/engine/index';
import { buildCandidates } from '../../src/projection/engine/rig/buildCandidates';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { measureCandidateCoverage } from '../../src/projection/engine/rig/measureCandidateCoverage';
import { ID_RENDER_SIZE_PX, type SelectionOptions } from '../../src/projection/engine/rig/rigTypes';
import { selectViews } from '../../src/projection/engine/rig/selectViews';

export interface SilhouetteFitSummary {
  ok: boolean;
  errorCode?: string;
  cameras?: {
    id: string;
    role: string;
    half: number; // from the returned frustum
    squareFrustum: boolean;
    expectedHalf: number; // larger silhouette extent / 2 x 1.04, from the model's vertices
    centerOffset: number; // distance in the image plane between the frustum centre and the silhouette centre
    pixelWorld: number; // world size of one id-render pixel at the unfitted frustum
  }[];
  fittedPicks?: { id: string; name: string; azimuthDeg: number; elevationDeg: number }[]; // aux cameras from chooseCameras
  unfittedPicks?: { name: string; azimuthDeg: number; elevationDeg: number }[]; // aux views from selection on unfitted frusta
}

// R7a: image axes of a view looking from `eye` at `target`, built from the up hints the spec names (world Y, or Z when straight up or down).
function imageAxes(eye: Vector3, target: Vector3): { right: Vector3; up: Vector3 } {
  const back = eye.clone().sub(target).normalize();
  const upHint = Math.abs(back.y) > 0.99 ? new Vector3(0, 0, back.y > 0 ? -1 : 1) : new Vector3(0, 1, 0);
  const right = upHint.clone().cross(back).normalize();
  const up = back.clone().cross(right).normalize();
  return { right, up };
}

// R7a: the silhouette extent of each chosen camera computed from the model's vertices (not from the id render the fit used),
// next to the picks chooseCameras made and the picks selection makes on the unfitted frusta.
export async function silhouetteFitFixture(fileName: string, options: SelectionOptions): Promise<SilhouetteFitSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const model = loaded.value;
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, options);
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };

    const positions = model.geometry.getAttribute('position');
    const index = model.geometry.getIndex();
    const referenced = new Set<number>();
    if (index) for (const vertex of index.array) referenced.add(vertex);
    else for (let i = 0; i < positions.count; i += 1) referenced.add(i);
    const points = [...referenced].map((i) => new Vector3().fromBufferAttribute(positions, i));

    const unfittedHalf = model.bounds.radius * 1.02;
    const pixelWorld = (2 * unfittedHalf) / ID_RENDER_SIZE_PX;
    const cameras = chosen.value.cameras.map((camera) => {
      const eye = new Vector3(...camera.position);
      const target = new Vector3(...camera.target);
      const { right, up } = imageAxes(eye, target);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const point of points) {
        const x = point.dot(right);
        const y = point.dot(up);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      const f = camera.frustum;
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      return {
        id: camera.id,
        role: camera.role,
        half: f.right,
        squareFrustum: f.left === -f.right && f.bottom === -f.top && f.top === f.right,
        expectedHalf: (Math.max(maxX - minX, maxY - minY) / 2) * 1.04,
        centerOffset: Math.hypot(target.dot(right) - centerX, target.dot(up) - centerY),
        pixelWorld,
      };
    });

    const candidates = buildCandidates(model.bounds, options.extraCandidates);
    const measured = measureCandidateCoverage(renderer, model.geometry, candidates, ID_RENDER_SIZE_PX);
    if (!measured.ok) return { ok: false, errorCode: measured.error.code };
    const selection = selectViews({
      coverage: measured.value.coverage,
      faceAreas: measured.value.faces.areas,
      coreCount: 6,
      labels: candidates.map((candidate) => candidate.name),
      options,
    });
    const unfittedPicks = [...selection.auxIndices, ...selection.extraIndices].map((i) => ({
      name: candidates[i]!.name,
      azimuthDeg: candidates[i]!.azimuthDeg,
      elevationDeg: candidates[i]!.elevationDeg,
    }));
    const fittedPicks = chosen.value.cameras
      .filter((camera) => camera.role === 'aux')
      .map((camera) => ({ id: camera.id, name: camera.name, azimuthDeg: camera.azimuthDeg, elevationDeg: camera.elevationDeg }));
    return { ok: true, cameras, fittedPicks, unfittedPicks };
  } finally {
    renderer.dispose();
  }
}

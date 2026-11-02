import type { WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import { buildCandidates } from './buildCandidates';
import { computeUnionAreaPct } from './computeFaceCoverage';
import { fitFrustumToPixelBounds } from './fitFrustum';
import { measureCandidateCoverage } from './measureCandidateCoverage';
import {
  ID_RENDER_SIZE_PX,
  type CandidateCamera,
  type RigCameraRecord,
  type SelectionOptions,
  type SelectionResult,
} from './rigTypes';
import { selectViews } from './selectViews';

const CORE_COUNT = 6;

function toCameraRecord(camera: CandidateCamera, id: string): RigCameraRecord {
  return {
    id,
    role: camera.role,
    ...(camera.layerIndex === undefined ? {} : { layerIndex: camera.layerIndex }),
    name: camera.name,
    azimuthDeg: camera.azimuthDeg,
    elevationDeg: camera.elevationDeg,
    frustum: { left: -camera.half, right: camera.half, bottom: -camera.half, top: camera.half, near: camera.near, far: camera.far },
    position: camera.position.toArray(),
    target: camera.target.toArray(),
  };
}

// R4-R8, R45: builds the candidates, finds what each covers, picks the aux views and fits every used frustum.
export function chooseCameras(
  renderer: WebGLRenderer,
  model: LoadedModel,
  options: SelectionOptions,
  hooks: ProgressHooks = {},
): Result<SelectionResult> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;

  const candidates = buildCandidates(model.bounds, options.extraCandidates);
  const measured = measureCandidateCoverage(renderer, model.geometry, candidates, ID_RENDER_SIZE_PX, hooks);
  if (!measured.ok) return measured;
  const { faces, coverage, visibleAnyAngle, silhouettes } = measured.value;

  const selection = selectViews({
    coverage,
    faceAreas: faces.areas,
    coreCount: CORE_COUNT,
    labels: candidates.map((candidate) => candidate.name),
    options,
    baselineCores: options.enabledCores,
    minAux: options.minAux,
  });

  const used = [...Array.from({ length: CORE_COUNT }, (_, i) => i), ...selection.auxIndices, ...selection.extraIndices];
  const cameras = used.map((candidateIndex, position) => {
    const candidate = candidates[candidateIndex]!;
    const silhouette = silhouettes[candidateIndex];
    const fitted = silhouette ? fitFrustumToPixelBounds(candidate, silhouette, ID_RENDER_SIZE_PX) : candidate;
    return toCameraRecord(fitted, position < CORE_COUNT ? `core-${position}` : `aux-${position - CORE_COUNT}`);
  });

  return {
    ok: true,
    value: {
      selection: {
        options,
        auxCameraIds: cameras.slice(CORE_COUNT).map((camera) => camera.id),
        requiredAuxCount: selection.auxIndices.length,
        baseCoveragePct: selection.baseCoveragePct,
        finalCoveragePct: selection.finalCoveragePct,
        stopReason: selection.stopReason,
        candidateCount: candidates.length,
        idRenderSizePx: ID_RENDER_SIZE_PX,
      },
      cameras,
      curve: selection.curve,
      diagnostics: {
        allCandidatesPct: computeUnionAreaPct(coverage, faces.areas),
        baseAnyAnglePct: computeUnionAreaPct(visibleAnyAngle, faces.areas, 0, CORE_COUNT),
        allAnyAnglePct: computeUnionAreaPct(visibleAnyAngle, faces.areas),
      },
    },
  };
}

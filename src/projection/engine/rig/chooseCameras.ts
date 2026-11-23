import type { WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import { buildCandidates } from './buildCandidates';
import { chooseCloseUps } from './chooseCloseUps';
import { computeFaceCentres, computeUnionAreaPct } from './computeFaceCoverage';
import { fitFrustumToPixelBounds } from './fitFrustum';
import { measureCandidateCoverage } from './measureCandidateCoverage';
import { renderTriangleIds } from './renderTriangleIds';
import {
  CLOSE_UP_DIRECTIONS,
  ID_RENDER_SIZE_PX,
  MAX_AUX_VIEWS,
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

// R56: the six core cameras, then close-up views in place of the whole-model aux views.
function chooseWithCloseUps(renderer: WebGLRenderer, model: LoadedModel, options: SelectionOptions, closeUpCount: number, hooks: ProgressHooks): Result<SelectionResult> {
  const cores = buildCandidates(model.bounds, false).slice(0, CORE_COUNT);
  const measured = measureCandidateCoverage(renderer, model.geometry, cores, ID_RENDER_SIZE_PX, hooks);
  if (!measured.ok) return measured;
  const { faces, coverage, visibleAnyAngle, silhouettes } = measured.value;
  const enabled = options.enabledCores ?? cores.map((_, i) => i);
  const baseline = enabled.map((i) => coverage[i]!);
  const plan = chooseCloseUps({
    bounds: model.bounds,
    faces,
    faceCentres: computeFaceCentres(model.geometry),
    baselineCoverage: baseline,
    maxCount: closeUpCount,
    renderVisible: (cameras) => {
      const renders = renderTriangleIds(renderer, model.geometry, cameras, ID_RENDER_SIZE_PX, hooks);
      return renders.ok ? { ok: true, value: renders.value.map((render) => render.visible) } : renders;
    },
  });
  if (!plan.ok) return plan;
  const fittedCores = cores.map((core, i) => (silhouettes[i] ? fitFrustumToPixelBounds(core, silhouettes[i]!, ID_RENDER_SIZE_PX) : core));
  const cameras = [...fittedCores, ...plan.value.cameras].map((camera, position) => toCameraRecord(camera, position < CORE_COUNT ? `core-${position}` : `aux-${position - CORE_COUNT}`));
  const baseCoveragePct = computeUnionAreaPct(baseline, faces.areas);
  const picked = plan.value.cameras.length;
  const baseAnyAnglePct = computeUnionAreaPct(visibleAnyAngle, faces.areas, 0, CORE_COUNT);
  return {
    ok: true,
    value: {
      selection: {
        options,
        auxCameraIds: cameras.slice(CORE_COUNT).map((camera) => camera.id),
        requiredAuxCount: picked,
        baseCoveragePct,
        finalCoveragePct: plan.value.coveragePct,
        stopReason: picked < closeUpCount ? 'no-gain' : closeUpCount < (options.closeUps ?? 0) ? 'cap' : 'count',
        candidateCount: CLOSE_UP_DIRECTIONS,
        idRenderSizePx: ID_RENDER_SIZE_PX,
      },
      cameras,
      curve: [
        { label: 'Core views only', count: 0, coveragePct: baseCoveragePct, gainPct: baseCoveragePct },
        ...plan.value.cameras.map((camera, i) => ({ label: camera.name, count: i + 1, coveragePct: plan.value.coverageAfterEachPct[i]!, gainPct: Math.round((plan.value.coverageAfterEachPct[i]! - (i === 0 ? baseCoveragePct : plan.value.coverageAfterEachPct[i - 1]!)) * 100) / 100 })),
      ],
      diagnostics: { allCandidatesPct: plan.value.coveragePct, baseAnyAnglePct, allAnyAnglePct: baseAnyAnglePct },
    },
  };
}

// R4-R8, R45, R56: builds the candidates, finds what each covers, picks the aux views and fits every used frustum.
export function chooseCameras(
  renderer: WebGLRenderer,
  model: LoadedModel,
  options: SelectionOptions,
  hooks: ProgressHooks = {},
): Result<SelectionResult> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;

  const closeUpCount = Math.min(options.closeUps ?? 0, options.maxAux, MAX_AUX_VIEWS, options.stopRule === 'count' ? (options.count ?? 0) : MAX_AUX_VIEWS);
  if (closeUpCount > 0) return chooseWithCloseUps(renderer, model, options, closeUpCount, hooks);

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

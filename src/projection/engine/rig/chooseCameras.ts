import type { WebGLRenderer } from 'three';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import { buildCandidates } from './buildCandidates';
import { buildUserViews } from './buildUserViews';
import { chooseCloseUps } from './chooseCloseUps';
import { computeFaceCentres, computeUnionAreaPct } from './computeFaceCoverage';
import { fitFrustumToPixelBounds } from './fitFrustum';
import { measureCandidateCoverage } from './measureCandidateCoverage';
import { applyReliefFit, isUsableDepthMultiple, RELIEF_VIEWS } from './reliefViews';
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
    ...(camera.relief === undefined ? {} : { relief: camera.relief }),
    ...(camera.recordsUp ? { up: camera.up.toArray() } : {}),
  };
}

type FitView = (view: CandidateCamera) => CandidateCamera;

// The candidates: the canonical views, or with `coreViews` the user's in place of the six core ones (custom-cameras R8).
function listCandidates(model: LoadedModel, coreViews: SelectionOptions['coreViews'], extraCandidates: boolean): CandidateCamera[] {
  const canonical = buildCandidates(model.bounds, extraCandidates);
  return coreViews ? [...buildUserViews(model.bounds, coreViews), ...canonical.slice(CORE_COUNT)] : canonical;
}

// The core slots that have an image; with user views only the slots they fill. Undefined is all of them.
function listEnabledCores({ coreViews, enabledCores }: SelectionOptions): number[] | undefined {
  if (!coreViews) return enabledCores;
  return (enabledCores ?? Array.from({ length: CORE_COUNT }, (_, slot) => slot)).filter((slot) => slot < coreViews.length);
}

// custom-cameras R11: the first enabled user view that sees none of the model.
function findEmptyUserView(options: SelectionOptions, candidates: CandidateCamera[], silhouettes: readonly unknown[]): CandidateCamera | undefined {
  if (!options.coreViews) return undefined;
  const slot = listEnabledCores(options)!.find((enabled) => !silhouettes[enabled]);
  return slot === undefined ? undefined : candidates[slot];
}

const failForEmptyView = (view: CandidateCamera) => engineFailure('view-empty', `${view.name} sees none of the model. Move or remove it.`);

// R56: the six core cameras, then close-up views in place of the whole-model aux views.
function chooseWithCloseUps(renderer: WebGLRenderer, model: LoadedModel, options: SelectionOptions, closeUpCount: number, fitView: FitView | undefined, hooks: ProgressHooks): Result<SelectionResult> {
  const wholeCores = listCandidates(model, options.coreViews, false).slice(0, CORE_COUNT);
  const cores = fitView ? wholeCores.map(fitView) : wholeCores;
  const measured = measureCandidateCoverage(renderer, model.geometry, cores, ID_RENDER_SIZE_PX, hooks);
  if (!measured.ok) return measured;
  const { faces, coverage, visibleAnyAngle, silhouettes } = measured.value;
  const empty = findEmptyUserView(options, cores, silhouettes);
  if (empty) return failForEmptyView(empty);
  const enabled = listEnabledCores(options) ?? cores.map((_, i) => i);
  const baseline = enabled.map((i) => coverage[i]!);
  const plan = chooseCloseUps({
    bounds: model.bounds,
    faces,
    faceCentres: computeFaceCentres(model.geometry),
    baselineCoverage: baseline,
    maxCount: closeUpCount,
    fitView,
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

  // bas-relief R1: the option turns relief on; without it the code flag decides. Nothing else reads the flag.
  const relief = options.relief ?? (RELIEF_VIEWS.enabled ? RELIEF_VIEWS : undefined);
  if (relief && !isUsableDepthMultiple(relief.depthMultiple)) return engineFailure('internal', `Unusable relief depth multiple: ${relief.depthMultiple}.`);
  const userViews = options.coreViews;
  if (userViews && (userViews.length < 1 || userViews.length > CORE_COUNT)) return engineFailure('internal', `Unusable number of user views: ${userViews.length}.`);
  const fitView: FitView | undefined = relief && ((view) => applyReliefFit(view, model.geometry, model.bounds.radius, relief.depthMultiple));

  const closeUpCount = Math.min(options.closeUps ?? 0, options.maxAux, MAX_AUX_VIEWS, options.stopRule === 'count' ? (options.count ?? 0) : MAX_AUX_VIEWS);
  if (closeUpCount > 0) return chooseWithCloseUps(renderer, model, options, closeUpCount, fitView, hooks);

  const listed = listCandidates(model, options.coreViews, options.extraCandidates);
  const unfitted = options.maxAux === 0 ? listed.slice(0, CORE_COUNT) : listed; // custom-cameras R26: with no auxiliary view to choose, only the core slots are rendered
  const candidates = fitView ? unfitted.map(fitView) : unfitted;
  const measured = measureCandidateCoverage(renderer, model.geometry, candidates, ID_RENDER_SIZE_PX, hooks);
  if (!measured.ok) return measured;
  const { faces, coverage, visibleAnyAngle, silhouettes } = measured.value;
  const empty = findEmptyUserView(options, candidates, silhouettes);
  if (empty) return failForEmptyView(empty);

  const selection = selectViews({
    coverage,
    faceAreas: faces.areas,
    coreCount: CORE_COUNT,
    labels: candidates.map((candidate) => candidate.name),
    options,
    baselineCores: listEnabledCores(options),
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

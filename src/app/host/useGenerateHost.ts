import { useCallback, useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import { listAtlasSizes, runLogStore, type GenerateState, type UvOptions } from '../../generation';
import type { LoadedModel } from '../../projection/engine';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../../viewport';
import { albedoSceneKey, describeAlbedoInForce } from '../generate/describeAlbedoInForce';
import { defaultDeps, type GenerateHostDeps } from '../generate/generateHostPorts';
import type { FailedRun, RunBackends, RunEnvironment, RunLog, RunStore, RunViewport } from '../generate/runKind';
import { RUN_KINDS, type RunKindId } from '../generate/runKinds';
import type { PreviewAtlasOutcome } from '../previewAtlas';
import type { ProjectionHost } from './useProjectionHost';

export interface GenerateHostOptions {
  store: RunStore;
  projectId: string;
  panel: StoreApi<GenerateState>;
  backends: RunBackends;
  viewport: RunViewport | null;
  engineModel: LoadedModel | null;
  project: ProjectRecord | null;
  host: Pick<ProjectionHost, 'enterGenerated' | 'open' | 'busy'>;
  canWrite: boolean;
  normalPanelOpen?: boolean; // normal-reauthor R3: the normal map's panel is open, so Generate and Generate UV are off
  textures?: readonly ModelTextureRecord[] | null; // the model file's own pictures (textures R24): the albedo in force when no picture overrides it
  materials?: readonly ModelMaterialRecord[] | null; // the shown model's materials (normal-map R2): where the source albedo is read and the result applied; null until listed
  onPicturesChanged?: () => void; // a normal map was stored: the project's pictures are read again
  ensureMasksPackage?: () => Promise<void>; // mask-generation R5: asked before the first paid call of a mask run; absent = no question
  reloadModel: () => Promise<string | null>; // the project's model changed (Generate UV): read and show it again; the message when it could not be shown
  runLog?: RunLog; // the session's run log (generate R25); defaults to the app's
  deps?: GenerateHostDeps;
}

export interface GenerateHost {
  onGenerate: () => void;
  onRetry: () => void;
  onKeepWithout: () => void; // custom R29, mask-generation R22: build the set from the images that came back
  onCancel: () => void;
  onGenerateUv: (options: UvOptions) => void;
  onPreviewAtlas: () => Promise<PreviewAtlasOutcome>;
}

type Held<Value> = { readonly current: Value };

// One press: the options as they are now (only the host a set is entered through is read later), and the signal its run claims.
function readRunEnvironment(latest: Held<GenerateHostOptions>, visit: Held<number>, claim: (controller: AbortController) => void): RunEnvironment {
  const { store, projectId, panel, backends, viewport, engineModel, materials, textures, runLog, ensureMasksPackage, onPicturesChanged, deps = defaultDeps } = latest.current;
  let token: number | null = null;
  return {
    projectId,
    panel,
    store,
    backends,
    viewport,
    engineModel,
    materials: materials ?? null,
    textures: textures ?? [],
    ports: deps,
    log: runLog ?? runLogStore.getState(),
    claimSignal: () => {
      const controller = new AbortController();
      token = visit.current;
      claim(controller);
      return controller.signal;
    },
    isCurrentRun: () => visit.current === token,
    enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
    ensureMasksPackage: ensureMasksPackage ?? (async () => undefined),
    onPicturesChanged: onPicturesChanged ?? (() => undefined),
    loadImageSizes: async () => {
      const settings = await store.loadAppSettings();
      return { enhancerImageMaxPx: settings.enhancerImageMaxPx, referenceImageMaxPx: settings.referenceImageMaxPx };
    },
  };
}

// The run a press of Generate starts. Normal has no Custom mode.
function runKindIdOf({ channel, mode }: Pick<GenerateState, 'channel' | 'mode'>): RunKindId {
  if (channel === 'normal') return 'normal';
  if (channel === 'metal-rough') return mode === 'custom' ? 'masks-custom' : 'masks';
  return mode === 'custom' ? 'albedo-custom' : 'albedo';
}

/**
 * Mode M8b2, generate R18 to R20: the Generate panel's handlers for one open project, and the scene state the panel needs.
 * Dispatch only: each run is a kind of `RUN_KINDS`. A run belongs to one visit of the project (a token bumped on
 * every project change and on unmount), so a run from an earlier visit can never write to the panel.
 */
export function useGenerateHost(options: GenerateHostOptions): GenerateHost {
  const { projectId, panel, project, engineModel, host, canWrite, materials } = options;
  const latest = useRef(options);
  latest.current = options;
  const visit = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const failed = useRef<FailedRun | null>(null); // generate R19: what Retry and Keep without repeat

  useEffect(() => {
    visit.current += 1;
    failed.current = null;
    panel.getState().setEnhancerSnapshot(null); // R41: a snapshot belongs to the project it was made in
    return () => {
      visit.current += 1;
      controller.current?.abort();
      controller.current = null;
    };
  }, [projectId, panel]);

  const uvSource = project?.mesh.uvSource ?? 'none';
  const hasProject = project !== null;
  const hasEngineModel = engineModel !== null;
  const setOpen = host.open !== null;
  const setBusy = host.busy;
  const normalPanelOpen = options.normalPanelOpen ?? false;
  // normal-map R2: the albedo picture in force on every material, known once the project and the material list are
  const albedoScene = project !== null && materials != null ? describeAlbedoInForce(project, materials, options.textures ?? []) : null;
  const albedoKey = albedoScene === null ? '' : albedoSceneKey(albedoScene);
  useEffect(() => {
    const scene = latest.current;
    const known = scene.project !== null && scene.materials != null ? describeAlbedoInForce(scene.project, scene.materials, scene.textures ?? []) : null;
    panel.getState().setSceneState({
      hasModel: hasProject && hasEngineModel,
      hasUvs: uvSource !== 'none',
      readOnly: !canWrite,
      setOpen,
      setBusy,
      normalPanelOpen,
      ...(known === null ? {} : { albedoInForce: known.inForce, sourceIsSquare: known.square }),
    });
  }, [panel, hasProject, hasEngineModel, uvSource, canWrite, setOpen, setBusy, normalPanelOpen, albedoKey]);

  // Starts what `begin` picks. A run that is not ready starts nothing and leaves Cancel and Retry as they are.
  const dispatch = useCallback((begin: (env: RunEnvironment) => Promise<FailedRun | null> | null): void => {
    let claimed: AbortController | null = null;
    const env = readRunEnvironment(latest, visit, (own) => {
      claimed = own;
      controller.current = own;
    });
    const outcome = begin(env);
    if (outcome === null) return;
    void outcome.then((kept) => {
      if (env.isCurrentRun()) failed.current = kept;
      if (controller.current === claimed) controller.current = null;
    });
  }, []);

  const onGenerate = useCallback(() => {
    failed.current = null;
    dispatch((env) => RUN_KINDS[runKindIdOf(env.panel.getState())].start(env));
  }, [dispatch]);
  // With no failed run, Retry starts the albedo run whatever the channel.
  const onRetry = useCallback(() => dispatch((env) => (failed.current === null ? RUN_KINDS.albedo.start(env) : failed.current.retry(env))), [dispatch]);
  const onKeepWithout = useCallback(() => dispatch((env) => failed.current?.keepWithout?.(env) ?? null), [dispatch]);
  const onCancel = useCallback(() => controller.current?.abort(), []);

  // R38: the atlas a run with the panel's size and render would send; no run, no provider, no log row.
  const onPreviewAtlas = useCallback(async (): Promise<PreviewAtlasOutcome> => {
    const env = readRunEnvironment(latest, visit, () => undefined);
    const { viewport, engineModel: model } = env;
    if (viewport === null || model === null) return { ok: false, error: 'The model is not ready yet.' };
    const state = env.panel.getState();
    const atlas = listAtlasSizes(state.maxTextureSize).find((option) => option.key === state.atlasKey);
    if (atlas === undefined) return { ok: false, error: 'This device cannot make an atlas of that size.' };
    return RUN_KINDS[runKindIdOf(state)].previewAtlas(env, { viewport, model, atlasSizePx: atlas.sizePx });
  }, []);

  const onGenerateUv = useCallback((uvOptions: UvOptions) => {
    const { store, projectId: id, panel: generatePanel, reloadModel, deps = defaultDeps } = latest.current;
    const token = visit.current;
    void deps.runUv(id, uvOptions, {
      panel: generatePanel.getState(),
      store,
      engine: deps.engine,
      newId: deps.newId,
      showModel: async () => {
        const problem = await reloadModel();
        if (problem !== null) throw new Error(problem);
      },
      isActiveProject: () => visit.current === token,
    });
  }, []);

  return { onGenerate, onRetry, onKeepWithout, onCancel, onGenerateUv, onPreviewAtlas };
}

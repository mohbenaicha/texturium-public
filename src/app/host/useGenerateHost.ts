import { useCallback, useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import { waitForPaint } from '../waitForPaint';
import { fingerprintImage, listAtlasSizes, makeImagePreview, runLogStore, scaleImageToMaxSide, type GenerateState, type RunLogActions, type UvOptions } from '../../generation';
import {
  captureAtlas,
  chooseCameras,
  captureSheet,
  createDefaultLayerValues,
  createSession,
  ensureUvs,
  exportModelGlb,
  fitAuxGrid,
  fitSheet,
  loadModel,
  measureTrimRects,
  validateReturned,
  type LoadedModel,
} from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { Viewport } from '../../viewport';
import type { ResolvedBackends } from '../backends/appBackends';
import { runGenerateAction, type RetryState } from '../generateAction';
import { createSheetModels } from '../generate/buildCustomGenerateInputs';
import type { CustomGenerateDeps } from '../generate/customTypes';
import { runCustomAction, type RetryCustomState } from '../generate/runCustomAction';
import { runCustomGenerate } from '../generate/runCustomGenerate';
import { runGenerate, type GenerateDeps } from '../generateFlow';
import { runGenerateUvAction } from '../generateUvAction';
import { previewAtlas, type PreviewAtlasOutcome } from '../previewAtlas';
import type { ProjectionHost } from './useProjectionHost';

interface GenerateHostDeps {
  run: typeof runGenerate;
  runCustom: typeof runCustomGenerate;
  runUv: typeof runGenerateUvAction;
  previewAtlas: typeof previewAtlas;
  engine: {
    chooseCameras: typeof chooseCameras;
    captureAtlas: typeof captureAtlas;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
    loadModel: typeof loadModel;
    ensureUvs: typeof ensureUvs;
    exportModelGlb: typeof exportModelGlb;
  };
  customEngine: CustomGenerateDeps['engine'];
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  scaleImage: GenerateDeps['scaleImage'];
  fingerprintImage: GenerateDeps['fingerprintImage'];
  waitForPaint: GenerateDeps['waitForPaint'];
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  newId: () => string;
  now: () => Date;
}

const defaultDeps: GenerateHostDeps = {
  run: runGenerate,
  runCustom: runCustomGenerate,
  runUv: runGenerateUvAction,
  previewAtlas,
  engine: { chooseCameras, captureAtlas, validateReturned, createSession, createDefaultLayerValues, loadModel, ensureUvs, exportModelGlb },
  customEngine: { chooseCameras, measureTrimRects, fitSheet, fitAuxGrid, captureSheet, validateReturned, createSession, createDefaultLayerValues },
  decodeImage: (blob) => createImageBitmap(blob),
  scaleImage: scaleImageToMaxSide,
  fingerprintImage,
  waitForPaint,
  makePreview: makeImagePreview,
  newId: () => crypto.randomUUID(),
  now: () => new Date(),
};

export interface GenerateHostOptions {
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'sweepOrphanSetFiles' | 'loadProject' | 'readBlob' | 'replaceProjectModel' | 'loadAppSettings'>;
  projectId: string;
  panel: StoreApi<GenerateState>;
  backends: Pick<ResolvedBackends, 'createImageGenerator' | 'createPromptEnhancer' | 'keys'>;
  viewport: Pick<Viewport, 'renderer' | 'snapshotLook'> | null;
  engineModel: LoadedModel | null;
  project: ProjectRecord | null;
  host: Pick<ProjectionHost, 'enterGenerated' | 'open' | 'busy'>;
  canWrite: boolean;
  reloadModel: () => Promise<string | null>; // the project's model changed (Generate UV): read and show it again; the message when it could not be shown
  runLog?: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setEnhancedPrompt' | 'setImage' | 'setSheetPicture' | 'finish'>; // the session's run log (generate R25); defaults to the app's
  deps?: GenerateHostDeps;
}

export interface GenerateHost {
  onGenerate: () => void;
  onRetry: () => void;
  onKeepWithout: () => void; // custom R29: build the set from the images that came back
  onCancel: () => void;
  onGenerateUv: (options: UvOptions) => void;
  onPreviewAtlas: () => Promise<PreviewAtlasOutcome>;
}

/**
 * Mode M8b2, generate R18 to R20: the Generate panel's handlers for one open project, and the scene state the panel needs.
 * Wiring only: the work is in `runGenerateAction` and `runGenerateUvAction`. A run belongs to one visit of the project (a token bumped on
 * every project change and on unmount), so a run from an earlier visit can never write to the panel.
 */
export function useGenerateHost(options: GenerateHostOptions): GenerateHost {
  const { projectId, panel, project, engineModel, host, canWrite } = options;
  const latest = useRef(options);
  latest.current = options;
  const visit = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const retry = useRef<RetryState | null>(null);
  const retryCustom = useRef<RetryCustomState | null>(null);

  useEffect(() => {
    visit.current += 1;
    retry.current = null;
    retryCustom.current = null;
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
  useEffect(() => {
    panel.getState().setSceneState({ hasModel: hasProject && hasEngineModel, hasUvs: uvSource !== 'none', readOnly: !canWrite, setOpen, setBusy });
  }, [panel, hasProject, hasEngineModel, uvSource, canWrite, setOpen, setBusy]);

  const startRun = useCallback(async (resume: RetryState | null): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, viewport, engineModel: model, runLog, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null) return;
    const mine = new AbortController();
    controller.current = mine;
    const token = visit.current;
    const kept = await runGenerateAction(id, {
      panel: generatePanel,
      run: deps.run,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: deps.engine,
        snapshotLook: () => viewport.snapshotLook(),
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        decodeImage: deps.decodeImage,
        scaleImage: deps.scaleImage,
        fingerprintImage: deps.fingerprintImage,
        waitForPaint: deps.waitForPaint,
        newId: deps.newId,
        now: deps.now,
      },
      loadImageSizes: async () => {
        const settings = await store.loadAppSettings();
        return { enhancerImageMaxPx: settings.enhancerImageMaxPx, referenceImageMaxPx: settings.referenceImageMaxPx };
      },
      signal: mine.signal,
      enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
      isCurrentRun: () => visit.current === token,
      log: runLog ?? runLogStore.getState(),
      makePreview: deps.makePreview,
      ...(resume === null ? {} : { resume }),
    });
    if (visit.current === token) retry.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  // Custom R13-R20, R29: the same wiring for a custom run; Retry and Keep without pass the failed run's state back.
  const startCustomRun = useCallback(async (resume: RetryCustomState | null, keepWithout: boolean): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, viewport, engineModel: model, runLog, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null) return;
    const mine = new AbortController();
    controller.current = mine;
    const token = visit.current;
    const { catalog, maxTextureSize } = generatePanel.getState();
    const kept = await runCustomAction(id, {
      panel: generatePanel,
      run: deps.runCustom,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: deps.customEngine,
        models: createSheetModels(catalog, maxTextureSize),
        snapshotLook: () => viewport.snapshotLook(),
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        decodeImage: deps.decodeImage,
        scaleImage: deps.scaleImage,
        fingerprintImage: deps.fingerprintImage,
        waitForPaint: deps.waitForPaint,
        newId: deps.newId,
        now: deps.now,
      },
      loadImageSizes: async () => {
        const settings = await store.loadAppSettings();
        return { enhancerImageMaxPx: settings.enhancerImageMaxPx, referenceImageMaxPx: settings.referenceImageMaxPx };
      },
      signal: mine.signal,
      enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
      isCurrentRun: () => visit.current === token,
      log: runLog ?? runLogStore.getState(),
      makePreview: deps.makePreview,
      ...(resume === null ? {} : { resume }),
      ...(keepWithout ? { keepWithout } : {}),
    });
    if (visit.current === token) retryCustom.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  const onGenerate = useCallback(() => {
    retry.current = null;
    retryCustom.current = null;
    if (latest.current.panel.getState().mode === 'custom') void startCustomRun(null, false);
    else void startRun(null);
  }, [startRun, startCustomRun]);
  const onRetry = useCallback(() => {
    if (retryCustom.current !== null) void startCustomRun(retryCustom.current, false);
    else void startRun(retry.current);
  }, [startRun, startCustomRun]);
  const onKeepWithout = useCallback(() => {
    if (retryCustom.current !== null) void startCustomRun(retryCustom.current, true);
  }, [startCustomRun]);
  const onCancel = useCallback(() => controller.current?.abort(), []);

  // R38: the atlas a run with the panel's size and render would send; no run, no provider, no log row.
  const onPreviewAtlas = useCallback(async (): Promise<PreviewAtlasOutcome> => {
    const { panel: generatePanel, viewport, engineModel: model, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null) return { ok: false, error: 'The model is not ready yet.' };
    const state = generatePanel.getState();
    const atlas = listAtlasSizes(state.maxTextureSize).find((option) => option.key === state.atlasKey);
    if (atlas === undefined) return { ok: false, error: 'This device cannot make an atlas of that size.' };
    return deps.previewAtlas(
      { atlasSizePx: atlas.sizePx, atlasRender: state.atlasRender, tileBorder: state.tileBorder },
      { renderer: viewport.renderer, model, engine: deps.engine, snapshotLook: () => viewport.snapshotLook(), signal: new AbortController().signal },
    );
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

import { useCallback, useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import type { GenerateState, UvOptions } from '../../generation';
import {
  captureAtlas,
  chooseCameras,
  createDefaultLayerValues,
  createSession,
  ensureUvs,
  exportModelGlb,
  loadModel,
  validateReturned,
  type LoadedModel,
} from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { Viewport } from '../../viewport';
import type { ResolvedBackends } from '../backends/appBackends';
import { runGenerateAction } from '../generateAction';
import { runGenerate, type GenerateCheckpoint } from '../generateFlow';
import { runGenerateUvAction } from '../generateUvAction';
import type { ProjectionHost } from './useProjectionHost';

export interface GenerateHostDeps {
  run: typeof runGenerate;
  runUv: typeof runGenerateUvAction;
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
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  newId: () => string;
  now: () => Date;
}

const defaultDeps: GenerateHostDeps = {
  run: runGenerate,
  runUv: runGenerateUvAction,
  engine: { chooseCameras, captureAtlas, validateReturned, createSession, createDefaultLayerValues, loadModel, ensureUvs, exportModelGlb },
  decodeImage: (blob) => createImageBitmap(blob),
  newId: () => crypto.randomUUID(),
  now: () => new Date(),
};

export interface GenerateHostOptions {
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'loadProject' | 'readBlob' | 'replaceProjectModel'>;
  projectId: string;
  panel: StoreApi<GenerateState>;
  backends: Pick<ResolvedBackends, 'createImageGenerator' | 'createPromptEnhancer' | 'keys'>;
  viewport: Pick<Viewport, 'renderer'> | null;
  engineModel: LoadedModel | null;
  project: ProjectRecord | null;
  host: Pick<ProjectionHost, 'enterGenerated' | 'open' | 'busy'>;
  canWrite: boolean;
  reloadModel: () => Promise<string | null>; // the project's model changed (Generate UV): read and show it again; the message when it could not be shown
  deps?: GenerateHostDeps;
}

export interface GenerateHost {
  onGenerate: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onGenerateUv: (options: UvOptions) => void;
  onDebugProjection: () => void;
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
  const checkpoint = useRef<GenerateCheckpoint | null>(null);

  useEffect(() => {
    visit.current += 1;
    checkpoint.current = null;
    return () => {
      visit.current += 1;
      controller.current?.abort();
      controller.current = null;
    };
  }, [projectId]);

  const uvSource = project?.mesh.uvSource ?? 'none';
  const hasProject = project !== null;
  const hasEngineModel = engineModel !== null;
  const setOpen = host.open !== null;
  const setBusy = host.busy;
  useEffect(() => {
    panel.getState().setSceneState({ hasModel: hasProject && hasEngineModel, hasUvs: uvSource !== 'none', readOnly: !canWrite, setOpen, setBusy });
  }, [panel, hasProject, hasEngineModel, uvSource, canWrite, setOpen, setBusy]);

  const startRun = useCallback(async (resume: GenerateCheckpoint | null): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, viewport, engineModel: model, deps = defaultDeps } = latest.current;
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
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        decodeImage: deps.decodeImage,
        newId: deps.newId,
        now: deps.now,
      },
      signal: mine.signal,
      enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
      isCurrentRun: () => visit.current === token,
      ...(resume === null ? {} : { resume }),
    });
    if (visit.current === token) checkpoint.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  const onGenerate = useCallback(() => {
    checkpoint.current = null;
    void startRun(null);
  }, [startRun]);
  const onRetry = useCallback(() => void startRun(checkpoint.current), [startRun]);
  const onCancel = useCallback(() => controller.current?.abort(), []);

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

  const onDebugProjection = useCallback(() => undefined, []);
  return { onGenerate, onRetry, onCancel, onGenerateUv, onDebugProjection };
}

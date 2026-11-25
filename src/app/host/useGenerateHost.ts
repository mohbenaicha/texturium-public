import { useCallback, useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import { waitForPaint } from '../waitForPaint';
import { fingerprintImage, listAtlasSizes, makeImagePreview, runLogStore, scaleImageToMaxSide, type GenerateState, type RunLogActions, type UvOptions } from '../../generation';
import { createWorkerEmbedder } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../materialMasks/table/loadMaterialVectors';
import {
  captureAtlas,
  captureLabelledSheet,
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
  readUvMesh,
  validateReturned,
  type LoadedModel,
} from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { ModelMaterialRecord, ModelTextureRecord, Viewport } from '../../viewport';
import type { ResolvedBackends } from '../../shell';
import { runGenerateAction, type RetryState } from '../generateAction';
import { createSheetModels } from '../generate/buildCustomGenerateInputs';
import type { CustomGenerateDeps } from '../generate/customTypes';
import { runCustomAction, type RetryCustomState } from '../generate/runCustomAction';
import { runCustomGenerate } from '../generate/runCustomGenerate';
import { albedoSceneKey, describeAlbedoInForce } from '../generate/describeAlbedoInForce';
import { ownImagesOf, readModelAlbedoOf } from '../textures/modelImageReaders';
import { runNormalAction, type RetryNormalState } from '../generate/runNormalAction';
import { decodePixelPicture, encodePixelPicture } from '../generate/normalPictureCodec';
import { runNormalGenerate, type NormalPixelDeps } from '../generate/runNormalGenerate';
import { createBrowserNormalWork } from '../../generation/normal/runNormalWork';
import { runMaskAction, type RetryMaskState } from '../generate/runMaskAction';
import { previewMaskAtlas } from '../generate/previewMaskAtlas';
import { runMaskCustomAction, type RetryMaskCustomState } from '../generate/runMaskCustomAction';
import { runMaskCustomGenerate } from '../generate/runMaskCustomGenerate';
import { runMaskGenerate } from '../generate/runMaskGenerate';
import type { MaskMatchingDeps } from '../generate/startMaskMatching';
import { runGenerate, type GenerateDeps } from '../generateFlow';
import { runGenerateUvAction } from '../generateUvAction';
import { previewAtlas, type PreviewAtlasOutcome } from '../previewAtlas';
import type { ProjectionHost } from './useProjectionHost';

interface GenerateHostDeps {
  run: typeof runGenerate;
  runCustom: typeof runCustomGenerate;
  runNormal: typeof runNormalGenerate;
  runMask: typeof runMaskGenerate;
  runMaskCustom: typeof runMaskCustomGenerate;
  runUv: typeof runGenerateUvAction;
  previewAtlas: typeof previewAtlas;
  previewMaskAtlas: typeof previewMaskAtlas;
  maskMatching: MaskMatchingDeps; // mask-generation R12: the shipped table and vectors, and the embedder (which falls back to keywords on its own)
  engine: {
    chooseCameras: typeof chooseCameras;
    captureAtlas: typeof captureAtlas;
    captureLabelledSheet: typeof captureLabelledSheet;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
    loadModel: typeof loadModel;
    ensureUvs: typeof ensureUvs;
    exportModelGlb: typeof exportModelGlb;
  };
  customEngine: CustomGenerateDeps['engine'];
  normalPixels: Omit<NormalPixelDeps, 'readMesh'> & { readUvMesh: typeof readUvMesh }; // normal-map R7, R20: the mesh accessor, the off-thread work and the picture codec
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
  runNormal: runNormalGenerate,
  runMask: runMaskGenerate,
  runMaskCustom: runMaskCustomGenerate,
  runUv: runGenerateUvAction,
  previewAtlas,
  previewMaskAtlas,
  maskMatching: { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors, embedder: createWorkerEmbedder() },
  engine: { chooseCameras, captureAtlas, captureLabelledSheet, validateReturned, createSession, createDefaultLayerValues, loadModel, ensureUvs, exportModelGlb },
  customEngine: { chooseCameras, measureTrimRects, fitSheet, fitAuxGrid, captureSheet, validateReturned, createSession, createDefaultLayerValues },
  normalPixels: { readUvMesh, work: createBrowserNormalWork(), decodePicture: decodePixelPicture, encodePicture: encodePixelPicture },
  decodeImage: (blob) => createImageBitmap(blob),
  scaleImage: scaleImageToMaxSide,
  fingerprintImage,
  waitForPaint,
  makePreview: makeImagePreview,
  newId: () => crypto.randomUUID(),
  now: () => new Date(),
};

export interface GenerateHostOptions {
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'sweepOrphanSetFiles' | 'loadProject' | 'readBlob' | 'replaceProjectModel' | 'loadAppSettings' | 'saveGeneratedPicture' | 'attachNormalRecipe' | 'deletePictures' | 'applyPicture' | 'saveMaskMatches'>;
  projectId: string;
  panel: StoreApi<GenerateState>;
  backends: Pick<ResolvedBackends, 'createImageGenerator' | 'createPromptEnhancer' | 'keys'>;
  viewport: Pick<Viewport, 'renderer' | 'snapshotLook'> | null;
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
  runLog?: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setEnhancedPrompt' | 'setImage' | 'setNormalMade' | 'setMaskSheet' | 'setMaskComponents' | 'setSheetPicture' | 'finish'>; // the session's run log (generate R25); defaults to the app's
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

/**
 * Mode M8b2, generate R18 to R20: the Generate panel's handlers for one open project, and the scene state the panel needs.
 * Wiring only: the work is in `runGenerateAction` and `runGenerateUvAction`. A run belongs to one visit of the project (a token bumped on
 * every project change and on unmount), so a run from an earlier visit can never write to the panel.
 */
export function useGenerateHost(options: GenerateHostOptions): GenerateHost {
  const { projectId, panel, project, engineModel, host, canWrite, materials } = options;
  const latest = useRef(options);
  latest.current = options;
  const visit = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const retry = useRef<RetryState | null>(null);
  const retryCustom = useRef<RetryCustomState | null>(null);
  const retryNormal = useRef<RetryNormalState | null>(null);
  const retryMask = useRef<RetryMaskState | null>(null);
  const retryMaskCustom = useRef<RetryMaskCustomState | null>(null);

  useEffect(() => {
    visit.current += 1;
    retry.current = null;
    retryCustom.current = null;
    retryNormal.current = null;
    retryMask.current = null;
    retryMaskCustom.current = null;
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

  // normal-map R7, R11: one call on the albedo picture in force; no viewport, engine capture or projection set is involved. Retry repeats the call.
  const startNormalRun = useCallback(async (resume: RetryNormalState | null): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, engineModel: model, materials: shown, textures, runLog, onPicturesChanged, deps = defaultDeps } = latest.current;
    if (shown == null) return;
    const pixelDeps = deps.normalPixels ?? defaultDeps.normalPixels;
    const mine = new AbortController();
    controller.current = mine;
    const token = visit.current;
    const kept = await runNormalAction(id, {
      panel: generatePanel,
      run: deps.runNormal,
      runDeps: {
        store,
        keys: backends.keys,
        createImageGenerator: backends.createImageGenerator,
        engine: { validateReturned: deps.engine.validateReturned },
        pixels: { readMesh: () => (model === null ? null : pixelDeps.readUvMesh(model)), work: pixelDeps.work, decodePicture: pixelDeps.decodePicture, encodePicture: pixelDeps.encodePicture },
        readModelAlbedo: readModelAlbedoOf(textures ?? []),
      },
      materials: ownImagesOf(textures ?? [], shown),
      signal: mine.signal,
      isCurrentRun: () => visit.current === token,
      log: runLog ?? runLogStore.getState(),
      makePreview: deps.makePreview,
      onPicturesChanged: onPicturesChanged ?? (() => undefined),
      now: () => deps.now().getTime(),
      ...(resume === null ? {} : { resume }),
    });
    if (visit.current === token) retryNormal.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  // mask-generation R3-R12: describe, then one image call on the albedo atlas, then a mask set that opens in projection mode. Retry passes the checkpoint back.
  const startMaskRun = useCallback(async (resume: RetryMaskState | null): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, viewport, engineModel: model, materials: shown, textures, runLog, ensureMasksPackage, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null || shown == null) return;
    const mine = new AbortController();
    controller.current = mine;
    const token = visit.current;
    const kept = await runMaskAction(id, {
      panel: generatePanel,
      run: deps.runMask,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: deps.engine,
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        ensureMasksPackage: ensureMasksPackage ?? (async () => undefined),
        matching: deps.maskMatching,
        decodeImage: deps.decodeImage,
        waitForPaint: deps.waitForPaint,
        newId: deps.newId,
        now: deps.now,
        readModelAlbedo: readModelAlbedoOf(textures ?? []),
      },
      materials: ownImagesOf(textures ?? [], shown),
      loadImageSizes: async () => {
        const settings = await store.loadAppSettings();
        return { enhancerImageMaxPx: settings.enhancerImageMaxPx, referenceImageMaxPx: settings.referenceImageMaxPx };
      },
      signal: mine.signal,
      enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
      isCurrentRun: () => visit.current === token,
      log: runLog ?? runLogStore.getState(),
      makePreview: deps.makePreview,
      now: () => deps.now().getTime(),
      ...(resume === null ? {} : { resume }),
    });
    if (visit.current === token) retryMask.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  // mask-generation R17-R22: the same run in custom mode: the plan's sheets are each drawn from the albedo and decomposed in one call. Retry passes the checkpoint back.
  const startMaskCustomRun = useCallback(async (resume: RetryMaskCustomState | null, keepWithout: boolean): Promise<void> => {
    const { store, projectId: id, panel: generatePanel, backends, viewport, engineModel: model, materials: shown, textures, runLog, ensureMasksPackage, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null || shown == null) return;
    const mine = new AbortController();
    controller.current = mine;
    const token = visit.current;
    const { catalog, maxTextureSize } = generatePanel.getState();
    const kept = await runMaskCustomAction(id, {
      panel: generatePanel,
      run: deps.runMaskCustom,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: { ...deps.customEngine, captureLabelledSheet: deps.engine.captureLabelledSheet },
        models: createSheetModels(catalog, maxTextureSize),
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        ensureMasksPackage: ensureMasksPackage ?? (async () => undefined),
        matching: deps.maskMatching,
        decodeImage: deps.decodeImage,
        waitForPaint: deps.waitForPaint,
        newId: deps.newId,
        now: deps.now,
        readModelAlbedo: readModelAlbedoOf(textures ?? []),
      },
      materials: ownImagesOf(textures ?? [], shown),
      loadImageSizes: async () => {
        const settings = await store.loadAppSettings();
        return { enhancerImageMaxPx: settings.enhancerImageMaxPx, referenceImageMaxPx: settings.referenceImageMaxPx };
      },
      signal: mine.signal,
      enterGenerated: (set, session) => latest.current.host.enterGenerated(set, session),
      isCurrentRun: () => visit.current === token,
      log: runLog ?? runLogStore.getState(),
      makePreview: deps.makePreview,
      now: () => deps.now().getTime(),
      ...(resume === null ? {} : { resume }),
      ...(keepWithout ? { keepWithout } : {}),
    });
    if (visit.current === token) retryMaskCustom.current = kept;
    if (controller.current === mine) controller.current = null;
  }, []);

  const onGenerate = useCallback(() => {
    retry.current = null;
    retryCustom.current = null;
    retryNormal.current = null;
    retryMask.current = null;
    retryMaskCustom.current = null;
    const { channel, mode } = latest.current.panel.getState();
    if (channel === 'normal') void startNormalRun(null);
    else if (channel === 'metal-rough' && mode === 'custom') void startMaskCustomRun(null, false);
    else if (channel === 'metal-rough') void startMaskRun(null);
    else if (channel === 'albedo' && latest.current.panel.getState().mode === 'custom') void startCustomRun(null, false);
    else if (channel === 'albedo') void startRun(null);
  }, [startRun, startCustomRun, startNormalRun, startMaskRun, startMaskCustomRun]);
  const onRetry = useCallback(() => {
    if (retryMaskCustom.current !== null) void startMaskCustomRun(retryMaskCustom.current, false);
    else if (retryMask.current !== null) void startMaskRun(retryMask.current);
    else if (retryNormal.current !== null) void startNormalRun(retryNormal.current);
    else if (retryCustom.current !== null) void startCustomRun(retryCustom.current, false);
    else void startRun(retry.current);
  }, [startRun, startCustomRun, startNormalRun, startMaskRun, startMaskCustomRun]);
  const onKeepWithout = useCallback(() => {
    if (retryMaskCustom.current !== null) void startMaskCustomRun(retryMaskCustom.current, true);
    else if (retryCustom.current !== null) void startCustomRun(retryCustom.current, true);
  }, [startCustomRun, startMaskCustomRun]);
  const onCancel = useCallback(() => controller.current?.abort(), []);

  // R38: the atlas a run with the panel's size and render would send; no run, no provider, no log row.
  const onPreviewAtlas = useCallback(async (): Promise<PreviewAtlasOutcome> => {
    const { store, projectId: id, panel: generatePanel, viewport, engineModel: model, materials: shown, textures, deps = defaultDeps } = latest.current;
    if (viewport === null || model === null) return { ok: false, error: 'The model is not ready yet.' };
    const state = generatePanel.getState();
    const atlas = listAtlasSizes(state.maxTextureSize).find((option) => option.key === state.atlasKey);
    if (atlas === undefined) return { ok: false, error: 'This device cannot make an atlas of that size.' };
    if (state.channel === 'metal-rough') { // mask-generation R23: a mask run's atlas, drawn from the albedo
      if (shown == null) return { ok: false, error: 'The model is not ready yet.' };
      return deps.previewMaskAtlas(
        { projectId: id, materials: ownImagesOf(textures ?? [], shown), atlasSizePx: atlas.sizePx },
        { renderer: viewport.renderer, model, engine: deps.engine, store, decodeImage: deps.decodeImage, readModelAlbedo: readModelAlbedoOf(textures ?? []), signal: new AbortController().signal },
      );
    }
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

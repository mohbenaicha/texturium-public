// Generate R19: what the host knows about a kind of run. A kind says when it can start and what Retry repeats; the host only holds what it gives back.
import type { StoreApi } from 'zustand';
import type { GenerateState, RunLogActions } from '../../generation';
import type { LoadedModel, ProjectionSession } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ResolvedBackends } from '../../shell';
import type { ModelMaterialRecord, ModelTextureRecord, Viewport } from '../../viewport';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import type { PreviewAtlasOutcome } from '../previewAtlas';
import type { GenerateHostDeps } from './generateHostPorts';

export type RunStore = Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'sweepOrphanSetFiles' | 'loadProject' | 'readBlob' | 'replaceProjectModel' | 'loadAppSettings' | 'saveGeneratedPicture' | 'attachNormalRecipe' | 'deletePictures' | 'applyPicture' | 'saveMaskMatches'>;
export type RunBackends = Pick<ResolvedBackends, 'createImageGenerator' | 'createPromptEnhancer' | 'keys'>;
export type RunViewport = Pick<Viewport, 'renderer' | 'snapshotLook'>;
export type RunLog = Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setEnhancedPrompt' | 'setImage' | 'setNormalMade' | 'setMaskSheet' | 'setMaskComponents' | 'setSheetPicture' | 'finish'>;

// What one press hands to a kind: the project as it was at the press. Only `enterGenerated` looks at the host of the moment it is called.
export interface RunEnvironment {
  projectId: string;
  panel: StoreApi<GenerateState>;
  store: RunStore;
  backends: RunBackends;
  viewport: RunViewport | null;
  engineModel: LoadedModel | null;
  materials: readonly ModelMaterialRecord[] | null; // null until listed
  textures: readonly ModelTextureRecord[];
  ports: GenerateHostDeps;
  log: RunLog;
  claimSignal: () => AbortSignal; // the run about to start becomes the one Cancel stops, in the current visit of the project
  isCurrentRun: () => boolean; // false once the project was left
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  ensureMasksPackage: () => Promise<void>;
  onPicturesChanged: () => void;
  loadImageSizes: () => Promise<ImageSizeCaps>;
}

export type ModelRunEnvironment = RunEnvironment & { viewport: RunViewport; engineModel: LoadedModel };
export type MaterialsRunEnvironment = RunEnvironment & { materials: readonly ModelMaterialRecord[] };

export const hasShownModel = (env: RunEnvironment): env is ModelRunEnvironment => env.viewport !== null && env.engineModel !== null;
export const hasListedMaterials = (env: RunEnvironment): env is MaterialsRunEnvironment => env.materials !== null;
export const hasShownModelAndMaterials = (env: RunEnvironment): env is ModelRunEnvironment & MaterialsRunEnvironment => hasShownModel(env) && hasListedMaterials(env);

// A failed run, ready to be repeated. Null instead of a promise: not ready, so this failed run stays.
export interface FailedRun {
  retry: (env: RunEnvironment) => Promise<FailedRun | null> | null;
  keepWithout?: (env: RunEnvironment) => Promise<FailedRun | null> | null; // custom R29, mask-generation R22
}

export interface AtlasPreviewTarget {
  viewport: RunViewport;
  model: LoadedModel;
  atlasSizePx: number;
}

export interface RunKind {
  start: (env: RunEnvironment) => Promise<FailedRun | null> | null; // null: not ready, nothing started
  previewAtlas: (env: RunEnvironment, target: AtlasPreviewTarget) => Promise<PreviewAtlasOutcome>; // generate R38: the atlas a run of this kind would send
}

export function defineRunKind<Ready extends RunEnvironment, Retry>(spec: {
  isReady: (env: RunEnvironment) => env is Ready;
  run: (env: Ready, signal: AbortSignal, resume: Retry | null, keepWithout: boolean) => Promise<Retry | null>; // resolves non-null only when Retry should be offered
  previewAtlas: RunKind['previewAtlas'];
  offersKeepWithout?: boolean;
}): RunKind {
  const launch = (env: RunEnvironment, resume: Retry | null, keepWithout: boolean): Promise<FailedRun | null> | null => {
    if (!spec.isReady(env)) return null;
    return spec.run(env, env.claimSignal(), resume, keepWithout).then(holdFailure);
  };
  const holdFailure = (resume: Retry | null): FailedRun | null => {
    if (resume === null) return null;
    const retry: FailedRun['retry'] = (env) => launch(env, resume, false);
    return spec.offersKeepWithout === true ? { retry, keepWithout: (env) => launch(env, resume, true) } : { retry };
  };
  return { start: (env) => launch(env, null, false), previewAtlas: spec.previewAtlas };
}

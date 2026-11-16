import type { WebGLRenderer } from 'three';
import type { AtlasRender, Canvas, CustomPlanRecord, EnhancerChoice, EnhancerSnapshot, GeneratedImage, ImageGenerator, PromptEnhancer, RecipeChannel, Result, RunError, RunStep, SheetSettings } from '../../generation';
import type { Provider, ProviderKeySource } from '../../keys';
import type {
  captureSheet,
  chooseCameras,
  CapturedSheet,
  createDefaultLayerValues,
  createSession,
  fitAuxGrid,
  fitSheet,
  FractionRect,
  LoadedModel,
  SheetFit,
  measureTrimRects,
  ProjectionSession,
  ReturnedImageRecord,
  SelectionResult,
  SnapshotLook,
  validateReturned,
} from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';

// Custom generation: what a run needs and what a failed run leaves behind (specs/generation/custom/data-model.md, contracts.md).

export interface CustomGenerateInputs {
  projectId: string;
  prompt: string;
  channel: RecipeChannel;
  references: Blob[]; // the lead sheet's only (R13)
  plan: CustomPlanRecord;
  atlasRender: AtlasRender;
  tileBorder: boolean;
  enhancer: EnhancerChoice | null; // null only for Keep without (R29), which asks no model
  enhancerLevel: string | null;
  enhancerImageMaxPx: number;
  referenceImageMaxPx: number | null;
  enhancerSnapshot?: EnhancerSnapshot;
  resume?: CustomCheckpoint;
  keepWithout?: boolean; // R29: with `resume`, build the set from the validated sheets and ask no model again
}

// One image of the run, fully resolved: a core sheet of the plan or the aux sheet (last), what to draw, on which canvas, and the aspect its
// returned image must have (R9-R12, R17).
export interface SheetJob {
  kind: 'core' | 'aux';
  settings: SheetSettings;
  cameras: number[]; // core indices; empty for the aux sheet
  index: number; // the image's place in the set: plan order, the aux sheet last
  fit: SheetFit;
  trims: FractionRect[]; // per camera in tile order; empty for the aux sheet
  expectedAspect: number; // canvas width / height
}

// The measured part of a run: the cameras, the six core silhouette boxes and which aux views were chosen.
export interface RunMeasurements {
  selection: SelectionResult;
  trims: FractionRect[];
}

export interface ValidatedImage {
  blob: Blob;
  mimeType: string;
  record: Omit<ReturnedImageRecord, 'blobKey'>;
}

export interface SheetProgress {
  captured?: CapturedSheet;
  returned?: GeneratedImage; // what the model sent back, before it was checked
  image?: ValidatedImage;
}

// What a failed run produced so far; Retry passes it back so no step is repeated (R18).
export interface CustomCheckpoint {
  used?: Pick<CustomGenerateInputs, 'plan' | 'prompt' | 'channel' | 'atlasRender' | 'tileBorder' | 'references' | 'enhancerImageMaxPx' | 'referenceImageMaxPx'>;
  selection?: SelectionResult;
  trims?: FractionRect[]; // the six core silhouette boxes
  sheets: SheetProgress[];
  enhancedPrompt?: string;
}

export interface CustomGenerateDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: {
    chooseCameras: typeof chooseCameras;
    measureTrimRects: typeof measureTrimRects;
    fitSheet: typeof fitSheet;
    fitAuxGrid: typeof fitAuxGrid;
    captureSheet: typeof captureSheet;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
  };
  models: {
    listCanvases: (settings: SheetSettings, idealAspect?: number) => Canvas[]; // the shapes the sheet's model can return at its resolution (R12)
    sizeOf: (settings: SheetSettings) => number; // the square side the resolution key stands for
  };
  createImageGenerator: (provider: Provider) => ImageGenerator;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  keys: Pick<ProviderKeySource, 'ensureUnlocked' | 'resolveKey'>;
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'sweepOrphanSetFiles'>;
  snapshotLook: () => SnapshotLook; // the viewport's scene as shown, used when the atlas render is 'viewport' (generate R37)
  decodeImage: (image: Blob) => Promise<ImageBitmap>;
  scaleImage: (image: Blob, maxPx: number) => Promise<Result<Blob, string>>;
  fingerprintImage: (image: Blob) => Promise<string>;
  waitForPaint: () => Promise<void>;
  report: (step: RunStep, fraction: number) => void;
  onEnhancedPrompt: (text: string) => void;
  onEnhancerSnapshot: (snapshot: EnhancerSnapshot) => void;
  onSheetCaptured: (sheetIndex: number, png: Blob) => void; // the run log row keeps it (R27)
  onSheetReturned: (sheetIndex: number, image: GeneratedImage) => void;
  signal: AbortSignal;
  newId: () => string;
  now: () => Date;
}

export type CustomOutcome =
  | { ok: true; value: { set: SavedSetRecord; session: ProjectionSession; enhancedPrompt: string } }
  | { ok: false; error: RunError; step: RunStep; checkpoint: CustomCheckpoint; failedSheets: number[] };

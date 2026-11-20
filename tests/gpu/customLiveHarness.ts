import { WebGLRenderer } from 'three';
import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { createSheetModels } from '../../src/app/generate/buildCustomGenerateInputs';
import type { CustomGenerateDeps } from '../../src/app/generate/customTypes';
import { runCustomGenerate } from '../../src/app/generate/runCustomGenerate';
import { waitForPaint } from '../../src/app/waitForPaint';
import { fingerprintImage, scaleImageToMaxSide } from '../../src/generation';
import { KNOWN_MODELS, findKnownModel } from '../../src/generation/catalog/knownModels';
import type { ProviderModelRecord } from '../../src/generation/catalog/modelTypes';
import { resolved } from '../keys/fakeResolveKey';
import { buildPresetPlan, type PresetName } from '../../src/generation/custom/presets';
import type { ModelCatalog } from '../../src/generation/generateStore';
import { captureSheet, chooseCameras, createDefaultLayerValues, createSession, ensureUvs, fitAuxGrid, fitSheet, loadModel, measureTrimRects, validateReturned } from '../../src/projection/engine';

const MODEL_FILE = 'kroot_elder_1model.glb';
const PROMPT = 'A hunched alien elder with weathered green scaly skin, a tattered cloak and bone ornaments, hand-painted fantasy style.';
const IMAGE_MODEL = 'gpt-image-2.5-sunburst';
const ENHANCER = { provider: 'openai', modelId: 'gpt-6-luna' } as const;

export interface LiveSheetResult {
  index: number;
  canvas: { width: number; height: number };
  imageWidth: number;
  imageHeight: number;
  snapshotBase64: string;
  imageBase64: string;
  mimeType: string;
}

export interface LiveCustomSummary {
  preset: PresetName;
  ok: boolean;
  errorMessage?: string;
  errorStep?: string;
  failedSheets: number[];
  enhancedPrompt?: string;
  steps: string[];
  sheets: LiveSheetResult[];
  cameraImageIndex: number[];
  sessionPhase?: string;
  enabledLayers?: boolean[];
  millis: number;
}

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const okVoid = { ok: true as const, value: undefined };

// Custom C12: one custom run of a preset against the real provider (sunburst at low quality, 1K), through the app's own flow and adapters; the key
// is handed in by the test from the environment and held only by this page.
export async function runLiveCustomPreset(args: { apiKey: string; preset: PresetName }): Promise<LiveCustomSummary> {
  const started = performance.now();
  const empty: LiveCustomSummary = { preset: args.preset, ok: false, failedSheets: [], steps: [], sheets: [], cameraImageIndex: [], millis: 0 };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${MODEL_FILE}`)).arrayBuffer());
    if (!loaded.ok) return { ...empty, errorMessage: loaded.error.message };
    let model = loaded.value;
    if (model.meshRecord.uvSource === 'none') {
      const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
      if (!unwrapped.ok) return { ...empty, errorMessage: unwrapped.error.message };
      model = unwrapped.value;
    }
    const image = findKnownModel('openai', IMAGE_MODEL) as ProviderModelRecord;
    const catalog: ModelCatalog = { gemini: [], openai: KNOWN_MODELS.filter((entry) => entry.provider === 'openai') as ProviderModelRecord[], openrouter: [] };
    const plan = buildPresetPlan(args.preset, image);
    const backends = createBrowserBackends();
    const snapshots = new Map<number, Blob>();
    const returned = new Map<number, Blob>();
    const steps: string[] = [];
    const deps: CustomGenerateDeps = {
      renderer,
      model,
      engine: { chooseCameras, measureTrimRects, fitSheet, fitAuxGrid, captureSheet, validateReturned, createSession, createDefaultLayerValues },
      models: createSheetModels(catalog, renderer.capabilities.maxTextureSize),
      createImageGenerator: backends.createImageGenerator,
      createPromptEnhancer: backends.createPromptEnhancer,
      keys: { ensureUnlocked: async () => okVoid, resolveKey: async () => resolved(args.apiKey) } as unknown as CustomGenerateDeps['keys'],
      store: { saveSet: async () => okVoid, writeBlob: async () => okVoid, deleteSet: async () => okVoid, sweepOrphanSetFiles: async () => ({ ok: true, value: { deleted: 0 } }) } as unknown as CustomGenerateDeps['store'],
      snapshotLook: () => {
        throw new Error('the grey render does not use the viewport look');
      },
      decodeImage: (blob) => createImageBitmap(blob),
      scaleImage: scaleImageToMaxSide,
      fingerprintImage,
      waitForPaint,
      report: (step) => {
        if (steps[steps.length - 1] !== step) steps.push(step);
      },
      onEnhancedPrompt: () => undefined,
      onEnhancerSnapshot: () => undefined,
      onSheetCaptured: (index, png) => void snapshots.set(index, png),
      onSheetReturned: (index, generated) => void returned.set(index, generated.blob),
      signal: AbortSignal.timeout(540_000),
      newId: () => crypto.randomUUID(),
      now: () => new Date(),
    };
    const outcome = await runCustomGenerate(
      { projectId: 'live', prompt: PROMPT, channel: 'albedo', references: [], plan, atlasRender: 'grey', tileBorder: true, enhancer: ENHANCER, enhancerLevel: null, enhancerImageMaxPx: 1024, referenceImageMaxPx: null },
      deps,
    );
    const millis = Math.round(performance.now() - started);
    if (!outcome.ok) return { ...empty, steps, millis, errorMessage: outcome.error.message, errorStep: outcome.step, failedSheets: outcome.failedSheets };
    const { set, session, enhancedPrompt } = outcome.value;
    const sheets: LiveSheetResult[] = [];
    for (const [index, atlas] of set.atlases.entries()) {
      const blob = returned.get(index);
      const bitmap = blob === undefined ? null : await createImageBitmap(blob);
      sheets.push({
        index,
        canvas: atlas.canvas,
        imageWidth: bitmap?.width ?? 0,
        imageHeight: bitmap?.height ?? 0,
        snapshotBase64: snapshots.has(index) ? await blobToBase64(snapshots.get(index)!) : '',
        imageBase64: blob === undefined ? '' : await blobToBase64(blob),
        mimeType: blob?.type ?? '',
      });
      bitmap?.close();
    }
    const snapshot = session.getSnapshot();
    const summary: LiveCustomSummary = { ...empty, ok: true, enhancedPrompt, steps, sheets, cameraImageIndex: set.cameras.map((camera) => camera.imageIndex ?? -1), sessionPhase: snapshot.phase, enabledLayers: [...snapshot.enabledLayers], millis };
    session.dispose();
    return summary;
  } finally {
    renderer.dispose();
  }
}

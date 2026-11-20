import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { KNOWN_MODELS } from '../../src/generation/catalog/knownModels';
import { resolved } from '../keys/fakeResolveKey';
import type { ProviderModelRecord } from '../../src/generation/catalog/modelTypes';
import type { SheetSettings } from '../../src/generation';
import { askDescribeModel } from '../../src/materialgen/app/project/askDescribeModel';
import { loadBaseMaterials } from '../../src/materialgen/app/panels/masks/loadBaseMaterials';
import { bindRunPorts, type DescribeTarget } from '../../src/materialgen/generation/ui/bindRunPorts';
import { buildJobs } from '../../src/materialgen/generation/run/buildJobs';
import { runGeneration } from '../../src/materialgen/generation/run/runGeneration';
import type { RunCheckpoint } from '../../src/materialgen/generation/run/runTypes';
import { inspectMasksRun } from '../../src/materialgen/generation/plan/inspectPlan';
import type { GenerationPlan } from '../../src/materialgen/generation/plan/planTypes';
import { createMasksSteps, type MasksBuild } from '../../src/materialgen/masks';
import { decodeImageFile } from '../../src/materialgen/maps';

export interface MasksLiveArgs {
  keys: { openai?: string; gemini?: string };
  albedoBase64: string;
  image: SheetSettings;
  describe: DescribeTarget;
  size: number; // S
}

export interface MasksLiveResult {
  ok: boolean;
  message: string;
  failures: string[];
  describeReply: string | null;
  components: Array<{ name: string; description: string; location: string }>;
  decompositionPrompt: string | null;
  imageModel: string;
  returned: { width: number; height: number; mimeType: string; base64: string } | null;
  labelsBase64: string | null; // the labels as a grey PNG (label number x 25)
  referenceBase64: string | null;
  millis: number;
}

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const fromBase64 = (text: string): Blob => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
};

async function greyPng(labels: { width: number; height: number; data: Uint8Array }): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = labels.width;
  canvas.height = labels.height;
  const context = canvas.getContext('2d')!;
  const out = context.createImageData(labels.width, labels.height);
  for (let i = 0; i < labels.data.length; i += 1) out.data.set([labels.data[i]! * 25, labels.data[i]! * 25, labels.data[i]! * 25, 255], i * 4);
  context.putImageData(out, 0, 0);
  return toBase64(await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png')));
}

/**
 * Masks live experiments (MASK-1 to MASK-4): one masks-only run (the describe step, then the decomposition image) against the real providers, through the
 * app's own run, adapters and masks steps. The keys are handed in by the test from the environment and held only by this page.
 */
export async function runLiveMasks(args: MasksLiveArgs): Promise<MasksLiveResult> {
  const started = performance.now();
  const result: MasksLiveResult = { ok: false, message: '', failures: [], describeReply: null, components: [], decompositionPrompt: null, imageModel: args.image.modelId, returned: null, labelsBase64: null, referenceBase64: null, millis: 0 };
  const backends = createBrowserBackends();
  const keys = { resolveKey: async (provider: 'openai' | 'gemini') => resolved(args.keys[provider] ?? null) };
  const catalog = {
    openai: KNOWN_MODELS.filter((entry) => entry.provider === 'openai' && entry.role === 'image') as ProviderModelRecord[],
    gemini: KNOWN_MODELS.filter((entry) => entry.provider === 'gemini' && entry.role === 'image') as ProviderModelRecord[],
    openrouter: [] as ProviderModelRecord[],
  };
  const environment = { catalog, hasKey: { openai: args.keys.openai !== undefined, gemini: args.keys.gemini !== undefined, openrouter: false }, describeProvider: args.describe.provider, referenceCount: 0, hasExistingAlbedo: false };
  const inspected = inspectMasksRun(args.image, environment);
  if (inspected.problem !== null) return { ...result, message: inspected.problem, millis: performance.now() - started };

  const askInner = askDescribeModel({ target: args.describe, keys, createPromptEnhancer: backends.createPromptEnhancer });
  let build: MasksBuild | null = null;
  const steps = createMasksSteps({
    askDescribe: async (text, image, signal) => {
      const answer = await askInner(text, image, signal);
      if (answer.ok) result.describeReply = answer.value;
      return answer;
    },
    loadTable: loadBaseMaterials,
    target: () => ({ size: args.size, albedoKey: 'albedo', feather: 1 }),
    commit: async (made) => {
      build = made;
      return true;
    },
  });
  let returnedBlob: Blob | null = null;
  const ports = bindRunPorts({
    backends: {
      createImageGenerator: backends.createImageGenerator,
      keys,
    },
    commitMaps: async () => true,
    masks: {
      ...steps,
      buildDecompositionPrompt: (answer) => {
        const prompt = steps.buildDecompositionPrompt(answer);
        result.components = answer.components.map(({ name, description, location }) => ({ name, description, location }));
        result.decompositionPrompt = prompt;
        return prompt;
      },
      acceptDecomposition: async (image, pixels, answer, signal) => {
        returnedBlob = image;
        return steps.acceptDecomposition(image, pixels, answer, signal);
      },
    },
  });

  const plan: GenerationPlan = { images: [{ maps: ['albedo'], settings: args.image }], decomposition: args.image };
  const albedoPixels = await decodeImageFile(new File([fromBase64(args.albedoBase64)], 'albedo.png', { type: 'image/png' }));
  if (!albedoPixels.ok) return { ...result, message: 'The albedo file could not be read', millis: performance.now() - started };
  const reference = await ports.makeAlbedoReference(albedoPixels.image);
  result.referenceBase64 = await toBase64(reference);
  const checkpoint: RunCheckpoint = { plan, userText: '', colorMode: 'albedo', references: [], finished: [], albedoReference: reference, describe: null };
  const report = await runGeneration({
    jobs: buildJobs({ cards: [inspected.card], problem: null }, 'albedo'),
    plan,
    userText: '',
    colorMode: 'albedo',
    references: [],
    materialSize: args.size,
    resume: checkpoint,
    signal: new AbortController().signal,
    ports,
  });
  result.ok = report.status === 'done';
  result.message = report.message;
  result.failures = report.failures.map((failure) => failure.message);
  const returned = returnedBlob as Blob | null;
  if (returned !== null) {
    const bitmap = await createImageBitmap(returned);
    result.returned = { width: bitmap.width, height: bitmap.height, mimeType: returned.type, base64: await toBase64(returned) };
  }
  const made = build as MasksBuild | null;
  if (made !== null) {
    result.labelsBase64 = await greyPng(made.labels as { width: number; height: number; data: Uint8Array });
  }
  result.millis = performance.now() - started;
  return result;
}

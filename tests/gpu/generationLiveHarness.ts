import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { KNOWN_MODELS } from '../../src/generation/catalog/knownModels';
import { resolved } from '../keys/fakeResolveKey';
import type { ProviderModelRecord } from '../../src/generation/catalog/modelTypes';
import type { SheetSettings } from '../../src/generation';
import { askDescribeModel } from '../../src/materialgen/app/project/askDescribeModel';
import { loadBaseMaterials } from '../../src/materialgen/app/panels/masks/loadBaseMaterials';
import { estimateImageCost } from '../../src/materialgen/generation/cost/estimateImageCost';
import { MASKS_STEPS_UNAVAILABLE, bindRunPorts, type DescribeTarget } from '../../src/materialgen/generation/ui/bindRunPorts';
import { buildJobs } from '../../src/materialgen/generation/run/buildJobs';
import { runGeneration } from '../../src/materialgen/generation/run/runGeneration';
import type { RunCheckpoint } from '../../src/materialgen/generation/run/runTypes';
import { inspectPlan } from '../../src/materialgen/generation/plan/inspectPlan';
import type { GenerationPlan, PlanMap } from '../../src/materialgen/generation/plan/planTypes';
import { createMasksSteps } from '../../src/materialgen/masks';
import { decodeImageFile, encodePngBlob, type GeneratedMap } from '../../src/materialgen/maps';

export interface GenerationLiveArgs {
  keys: { openai?: string; gemini?: string };
  images: Array<{ maps: PlanMap[]; settings: SheetSettings }>;
  decomposition: SheetSettings | null;
  describe: DescribeTarget;
  userText: string;
  size: number; // S
  leadAlbedoBase64?: string; // a lead that is already made: Image 1 (Albedo alone) is not called again and its albedo is the reference
  existingAlbedoBase64?: string; // the project's own Albedo, the albedo reference of a plan that holds no Albedo (generation R6): every image starts at once
  spendCapUsd: number; // the run is refused, before any call, when its estimate is above this
  dryRun?: boolean; // inspect the plan and estimate the cost only; no call is made
}

export interface LiveJobSummary {
  id: string;
  label: string;
  maps: string[];
  model: string;
  resolutionKey: string;
  quality: string | null;
  canvas: string;
  layout: string;
  tilePx: number;
  estimateUsd: number | null;
  canvasWidth: number;
  canvasHeight: number;
  tileRects: Array<{ x: number; y: number; width: number; height: number }>; // in canvas pixels, one per map in order
}

export interface LiveAttemptSummary {
  jobId: string;
  status: string;
  canvas: string;
  layout: string;
  tilePx: number;
  returnedSize: string | null;
  mimeType: string | null;
  durationMs: number;
  error: string | null;
  prompt: string;
}

export interface GenerationLiveResult {
  ok: boolean;
  status: string;
  message: string;
  problem: string | null;
  failures: string[];
  estimatedUsd: number | null;
  jobs: LiveJobSummary[];
  attempts: LiveAttemptSummary[];
  returned: Array<{ jobId: string; width: number; height: number; mimeType: string; base64: string }>;
  tiles: Array<{ kind: string; width: number; height: number; base64: string }>;
  describeComponents: number | null;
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

/**
 * Generation live experiments (GEN-1 to GEN-4): one whole run of a plan (map images, split, commit, and the describe step plus decomposition image when the plan has
 * one) against the real providers, through the app's own plan inspection, jobs, run, adapters and masks steps. The keys are handed in by the test from the
 * environment and held only by this page. A run whose cost estimate is above `spendCapUsd` is refused before any call.
 */
export async function runLiveGeneration(args: GenerationLiveArgs): Promise<GenerationLiveResult> {
  const started = performance.now();
  const result: GenerationLiveResult = { ok: false, status: 'refused', message: '', problem: null, failures: [], estimatedUsd: null, jobs: [], attempts: [], returned: [], tiles: [], describeComponents: null, millis: 0 };
  const backends = createBrowserBackends();
  const keys = { resolveKey: async (provider: 'openai' | 'gemini') => resolved(args.keys[provider] ?? null) };
  const catalog = {
    openai: KNOWN_MODELS.filter((entry) => entry.provider === 'openai' && entry.role === 'image') as ProviderModelRecord[],
    gemini: KNOWN_MODELS.filter((entry) => entry.provider === 'gemini' && entry.role === 'image') as ProviderModelRecord[],
    openrouter: [] as ProviderModelRecord[],
  };
  const environment = {
    catalog,
    hasKey: { openai: args.keys.openai !== undefined, gemini: args.keys.gemini !== undefined, openrouter: false },
    describeProvider: args.decomposition === null ? null : args.describe.provider,
    referenceCount: 0,
    hasExistingAlbedo: args.existingAlbedoBase64 !== undefined,
  };
  const plan: GenerationPlan = { images: args.images, decomposition: args.decomposition };
  const report = inspectPlan(plan, environment);
  if (report.problem !== null) return { ...result, problem: report.problem, message: report.problem, millis: performance.now() - started };

  const jobs = buildJobs(report, 'albedo');
  const leadDone = args.leadAlbedoBase64 !== undefined;
  const pending = jobs.filter((job) => !(leadDone && job.id === 'image-1'));
  let estimated: number | null = 0;
  result.jobs = jobs.map((job) => {
    const estimateUsd = estimateImageCost({ modelId: job.settings.modelId, resolutionKey: job.settings.resolutionKey, quality: job.settings.quality, canvas: job.layout.canvas });
    if (pending.includes(job)) estimated = estimateUsd === null || estimated === null ? null : estimated + estimateUsd;
    return {
      id: job.id, label: job.label, maps: job.maps, model: job.settings.modelId, resolutionKey: job.settings.resolutionKey, quality: job.settings.quality,
      canvas: `${job.layout.canvas.width}x${job.layout.canvas.height}`, layout: `${job.layout.grid.cols}x${job.layout.grid.rows}`, tilePx: job.layout.tileSide, estimateUsd,
      canvasWidth: job.layout.canvas.width, canvasHeight: job.layout.canvas.height, tileRects: job.layout.tiles.map((tile) => ({ ...tile })),
    };
  });
  result.estimatedUsd = estimated;
  if (estimated === null) return { ...result, message: 'The cost of this run cannot be estimated, so it was not made.', millis: performance.now() - started };
  if (estimated > args.spendCapUsd) return { ...result, message: `Estimated $${estimated.toFixed(3)} is above the cap of $${args.spendCapUsd.toFixed(3)}; nothing was called.`, millis: performance.now() - started };
  if (args.dryRun === true) return { ...result, status: 'dry-run', ok: true, message: 'Dry run: nothing was called.', millis: performance.now() - started };

  let masks = MASKS_STEPS_UNAVAILABLE;
  if (args.decomposition !== null) {
    const askInner = askDescribeModel({ target: args.describe, keys, createPromptEnhancer: backends.createPromptEnhancer });
    masks = createMasksSteps({
      askDescribe: async (text, image, signal) => {
        const answer = await askInner(text, image, signal);
        return answer;
      },
      loadTable: loadBaseMaterials,
      target: () => ({ size: args.size, albedoKey: 'albedo', feather: 1 }),
      commit: async () => true,
    });
  }
  const committed: GeneratedMap[] = [];
  const sent: Array<{ prompt: string; blob: Blob; mimeType: string }> = [];
  const ports = bindRunPorts({
    backends: { createImageGenerator: backends.createImageGenerator, keys },
    commitMaps: async (maps) => {
      committed.push(...maps);
      return true;
    },
    masks: {
      ...masks,
      describeAlbedo: async (reference, userText, signal) => {
        const answer = await masks.describeAlbedo(reference, userText, signal);
        if (answer.ok) result.describeComponents = answer.value.components.length;
        return answer;
      },
    },
  });
  const generate = ports.generateImage;
  ports.generateImage = async (provider, request, signal) => {
    const outcome = await generate(provider, request, signal);
    if (outcome.ok) sent.push({ prompt: request.prompt, blob: outcome.value.blob, mimeType: outcome.value.mimeType });
    return outcome;
  };

  let resume: RunCheckpoint | null = null;
  if (leadDone) {
    const lead = await decodeImageFile(new File([fromBase64(args.leadAlbedoBase64!)], 'albedo.png', { type: 'image/png' }));
    if (!lead.ok) return { ...result, message: 'The lead albedo could not be read', millis: performance.now() - started };
    resume = { plan, userText: args.userText, colorMode: 'albedo', references: [], finished: ['image-1'], albedoReference: await ports.makeAlbedoReference(lead.image), describe: null };
  }
  if (!leadDone && args.existingAlbedoBase64 !== undefined) {
    const existing = await decodeImageFile(new File([fromBase64(args.existingAlbedoBase64)], 'albedo.png', { type: 'image/png' }));
    if (!existing.ok) return { ...result, message: 'The existing albedo could not be read', millis: performance.now() - started };
    resume = { plan, userText: args.userText, colorMode: 'albedo', references: [], finished: [], albedoReference: await ports.makeAlbedoReference(existing.image), describe: null };
  }
  const run = await runGeneration({ jobs, plan, userText: args.userText, colorMode: 'albedo', references: [], materialSize: args.size, resume, signal: new AbortController().signal, ports });
  result.ok = run.status === 'done';
  result.status = run.status;
  result.message = run.message;
  result.failures = run.failures.map((failure) => failure.message);
  result.attempts = run.attempts.map((attempt) => ({
    jobId: attempt.jobId, status: attempt.status, canvas: attempt.canvas, layout: attempt.layout, tilePx: attempt.tilePx, returnedSize: attempt.returnedSize,
    mimeType: attempt.mimeType, durationMs: attempt.durationMs, error: attempt.error, prompt: attempt.prompt,
  }));
  for (const attempt of run.attempts) {
    const match = sent.find((entry) => entry.prompt === attempt.prompt);
    if (match === undefined) continue;
    const bitmap = await createImageBitmap(match.blob);
    result.returned.push({ jobId: attempt.jobId, width: bitmap.width, height: bitmap.height, mimeType: match.mimeType, base64: await toBase64(match.blob) });
  }
  for (const map of committed) {
    result.tiles.push({ kind: map.kind, width: map.image.width, height: map.image.height, base64: await toBase64(await encodePngBlob(map.image)) });
  }
  result.millis = performance.now() - started;
  return result;
}

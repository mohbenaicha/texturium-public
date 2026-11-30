// How each run flow turns a refused key and a rejected returned picture into the panel's error (generate R9, R14, R19; custom R17, R19;
// mask-generation R16; normal-map R9). Driven through each flow, so it holds wherever the mapping lives.
import { describe, expect, it } from 'vitest';
import { enhanceFromImage, type EnhanceDeps, type EnhanceRequest } from '../../../src/app/generate/enhanceFromImage';
import type { SheetJob, SheetProgress } from '../../../src/app/generate/customTypes';
import { generateOneSheet, type SheetCallDeps } from '../../../src/app/generate/generateOneSheet';
import { runMaskGenerate } from '../../../src/app/generate/runMaskGenerate';
import { runNormalGenerate } from '../../../src/app/generate/runNormalGenerate';
import { runGenerate, type GenerateDeps, type GenerateInputs } from '../../../src/app/generateFlow';
import type { RunError } from '../../../src/generation';
import { listPlanCameras } from '../../../src/generation/custom/planCameras';
import type { KeyError, Provider } from '../../../src/keys';
import type { EngineError } from '../../../src/projection/engine';
import { resolved } from '../../keys/fakeResolveKey';
import { captured, inputs as maskInputs, maskHarness } from './maskRunFakes';
import { makeInputs as normalInputs, setupNormalRun } from './normalRunFakes';

const KEY_ERRORS: Record<'missing' | 'cancelled', KeyError> = {
  missing: { code: 'vault-missing', message: 'There are no saved keys yet.' },
  cancelled: { code: 'password-cancelled', message: 'No password was entered.' },
};
type Refusal = keyof typeof KEY_ERRORS;

// A key source that refuses one provider and answers the others.
const refusing = (provider: Provider, refusal: Refusal) => async (asked: Provider) =>
  asked === provider ? { ok: false as const, error: KEY_ERRORS[refusal] } : resolved('key-0123456789');

const png = () => new Blob(['png'], { type: 'image/png' });

type ErrorOf = Promise<RunError | undefined>;
const errorOf = async (outcome: Promise<{ ok: true } | { ok: false; error: RunError }>): ErrorOf => {
  const result = await outcome;
  return result.ok ? undefined : result.error;
};

const albedoInputs: GenerateInputs = {
  projectId: 'p1', prompt: 'steel', channel: 'albedo', references: [], provider: 'gemini', modelId: 'nano-banana', resolutionKey: '1K', sizePx: 1024,
  atlasSizePx: 2048, atlasRender: 'grey', tileBorder: false, quality: 'minimal', enhancer: { provider: 'openai', modelId: 'gpt-6-luna' }, enhancerLevel: 'none',
  enhancerImageMaxPx: 1024, referenceImageMaxPx: null,
};

function albedoDeps(over: { resolveKey?: unknown; validateReturned?: unknown } = {}): GenerateDeps {
  return {
    renderer: {},
    model: {},
    engine: {
      chooseCameras: () => ({ ok: true, value: { selection: { options: {} }, cameras: [], curve: [], diagnostics: {} } }),
      captureAtlas: async () => ({ ok: true, value: captured }),
      validateReturned: over.validateReturned ?? (async () => ({ ok: true, value: {} })),
    },
    createImageGenerator: () => ({ generate: async () => ({ ok: true, value: { blob: png(), mimeType: 'image/png' } }) }),
    createPromptEnhancer: () => ({ enhance: async () => ({ ok: true, value: 'enhanced' }) }),
    keys: { ensureUnlocked: async () => ({ ok: true, value: undefined }), resolveKey: over.resolveKey ?? (async () => resolved('key-0123456789')) },
    store: {},
    scaleImage: async (image: Blob) => ({ ok: true, value: image }),
    snapshotLook: () => ({ scene: {}, enter: () => () => undefined }),
    fingerprintImage: async () => 'fp',
    report: () => undefined,
    onEnhancedPrompt: () => undefined,
    onEnhancerSnapshot: () => undefined,
    onAtlasCaptured: () => undefined,
    onImageReturned: () => undefined,
    signal: new AbortController().signal,
  } as unknown as GenerateDeps;
}

const enhanceRequest: EnhanceRequest = { enhancer: { provider: 'openai', modelId: 'gpt-6-luna' }, enhancerLevel: 'none', channel: 'albedo', prompt: 'steel', atlasRender: 'grey', tileBorder: false, atlasSizePx: 2048, enhancerImageMaxPx: 1024 };

const sheetJob = { index: 1, kind: 'core', settings: { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' }, cameras: [1, 3], fit: { canvas: { width: 1024, height: 1024 }, tiles: [] }, trims: [], expectedAspect: 1 } as unknown as SheetJob;

function sheetDeps(over: { resolveKey?: unknown; validateReturned?: unknown } = {}): SheetCallDeps {
  return {
    models: { listCanvases: () => [], sizeOf: () => 1024 },
    createImageGenerator: () => ({ generate: async () => ({ ok: true, value: { blob: png(), mimeType: 'image/png' } }) }),
    keys: { resolveKey: over.resolveKey ?? (async () => resolved('key-0123456789')) },
    engine: { validateReturned: over.validateReturned ?? (async () => ({ ok: true, value: {} })) },
    signal: new AbortController().signal,
    onSheetReturned: () => undefined,
  } as unknown as SheetCallDeps;
}
const sheet = (): SheetProgress => ({ captured: { png: png(), cameras: [] } as unknown as NonNullable<SheetProgress['captured']> });
const runSheet = (deps: SheetCallDeps) => generateOneSheet(sheetJob, sheet(), { description: 'steel', channel: 'albedo', atlasRender: 'grey', references: [], leadCameras: null, names: listPlanCameras({ sheets: [], aux: null }) }, deps);

// Every place a flow looks a key up: the provider asked there, and the run of the flow that reaches it.
const KEY_SITES: { site: string; spec: string; provider: Provider; run: (refusal: Refusal) => ErrorOf; missing: Partial<RunError> }[] = [
  {
    site: 'albedo image call', spec: 'generate R14', provider: 'gemini',
    run: (refusal) => errorOf(runGenerate(albedoInputs, albedoDeps({ resolveKey: refusing('gemini', refusal) }))),
    missing: { category: 'auth', retryable: false, message: 'Add a Gemini key in Settings.' },
  },
  {
    site: 'enhancer', spec: 'generate R14', provider: 'openai',
    run: (refusal) => errorOf(enhanceFromImage(png(), enhanceRequest, { keys: { resolveKey: refusing('openai', refusal) }, scaleImage: async (image: Blob) => ({ ok: true, value: image }), signal: new AbortController().signal } as unknown as EnhanceDeps)),
    missing: { category: 'auth', retryable: false, message: 'Add a OpenAI key in Settings.' },
  },
  {
    site: 'mask describe call', spec: 'generate R14', provider: 'openai',
    run: (refusal) => errorOf(runMaskGenerate(maskInputs(), maskHarness({ keys: { resolveKey: refusing('openai', refusal) as never } }).deps)),
    missing: { category: 'auth', retryable: false, message: 'Add a OpenAI key in Settings.' },
  },
  {
    site: 'mask image call', spec: 'generate R14', provider: 'gemini',
    run: (refusal) => errorOf(runMaskGenerate(maskInputs(), maskHarness({ keys: { resolveKey: refusing('gemini', refusal) as never } }).deps)),
    missing: { category: 'auth', retryable: false, message: 'Add a Gemini key in Settings.' },
  },
  {
    site: 'normal image call', spec: 'generate R14', provider: 'openai',
    run: (refusal) => {
      const h = setupNormalRun();
      return errorOf(runNormalGenerate(normalInputs(), { ...h.deps, keys: { ...h.deps.keys, resolveKey: refusing('openai', refusal) as never } }));
    },
    missing: { category: 'auth', retryable: false, message: 'Add a OpenAI key in Settings.' },
  },
  {
    site: 'custom sheet call', spec: 'custom R19', provider: 'openai',
    run: (refusal) => errorOf(runSheet(sheetDeps({ resolveKey: refusing('openai', refusal) }))),
    missing: { category: 'auth', retryable: true, message: 'Image 2 (Right, Left): Add a OpenAI key in Settings.' }, // the vault locked mid-run: Retry asks again
  },
];

describe.each(KEY_SITES)('a refused key at the $site', ({ spec, run, missing }) => {
  it(`${spec} no saved key is an auth error that says which key to add`, async () => {
    expect(await run('missing')).toEqual(missing);
  });

  it('generate R19 a cancelled password prompt is a cancel, not a failure', async () => {
    expect(await run('cancelled')).toMatchObject({ category: 'aborted', retryable: false });
  });
});

type Validator = () => Promise<{ ok: false; error: EngineError }>;
const rejecting = (code: EngineError['code']): Validator => async () => ({ ok: false, error: { code, message: `engine ${code}` } });

// The four places a returned picture is checked.
const VALIDATORS: { flow: string; spec: string; run: (validate: Validator) => ErrorOf }[] = [
  { flow: 'albedo run', spec: 'generate R9', run: (validate) => errorOf(runGenerate(albedoInputs, albedoDeps({ validateReturned: validate }))) },
  { flow: 'custom sheet', spec: 'custom R17', run: (validate) => errorOf(runSheet(sheetDeps({ validateReturned: validate }))) },
  { flow: 'mask run', spec: 'mask-generation R16', run: (validate) => errorOf(runMaskGenerate(maskInputs(), maskHarness({ engine: { validateReturned: validate as never } }).deps)) },
  {
    flow: 'normal run', spec: 'normal-map R9',
    run: (validate) => {
      const h = setupNormalRun();
      return errorOf(runNormalGenerate(normalInputs(), { ...h.deps, engine: { validateReturned: validate as never } }));
    },
  },
];

describe.each(VALIDATORS)('a rejected returned picture in the $flow', ({ flow, spec, run }) => {
  const named = (message: string) => (flow === 'custom sheet' ? `Image 2 (Right, Left): ${message}` : message);

  it(`${spec} a wrong shape is a validation error that can be retried`, async () => {
    expect(await run(rejecting('aspect-mismatch'))).toEqual({ category: 'validation', retryable: true, message: named('engine aspect-mismatch') });
  });

  it(`${spec} a picture the engine cannot take for another reason is also a retryable validation error`, async () => {
    expect(await run(rejecting('internal'))).toEqual({ category: 'validation', retryable: true, message: named('engine internal') });
  });

  it(`${spec} an abort from the check stays a cancel`, async () => {
    expect(await run(rejecting('aborted'))).toMatchObject({ category: 'aborted', retryable: false });
  });
});

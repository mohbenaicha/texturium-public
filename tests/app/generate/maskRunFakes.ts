import { vi, type Mock } from 'vitest';
import type { MaskRunDeps, MaskRunInputs } from '../../../src/app/generate/runMaskGenerate';
import type { ProviderError } from '../../../src/generation';
import type { CapturedAtlas } from '../../../src/projection/engine';
import { resolved } from '../../keys/fakeResolveKey';
import { sampleNewSet } from '../../projects/store/storeFixtures';

export const callsOf = (fn: unknown): unknown[][] => (fn as Mock).mock.calls;
export const KEYS = { gemini: 'gemini-key-0123456789', openai: 'openai-key-0123456789' } as const;
export const providerError = (category: ProviderError['category'], retryable: boolean, extra: Partial<ProviderError> = {}): ProviderError => ({ category, retryable, message: `provider ${category}`, ...extra });

export const COMPONENTS_JSON = JSON.stringify([
  { name: 'Wood', description: 'oak planks', location: 'front: base' },
  { name: 'Steel', description: 'brushed steel band', location: 'top: rim' },
]);

const base = sampleNewSet('x');
export const captured: CapturedAtlas = { png: new Blob(['atlas-bytes'], { type: 'image/png' }), atlas: base.atlases[0]!, cameras: base.cameras };
const selection = { selection: { ...base.selection }, cameras: base.cameras.map((camera) => ({ ...camera })), curve: [], diagnostics: {} };
const returnedRecord = { blobKey: 'hash', sha256: 'hash', width: 1024, height: 1024, mime: 'image/png' };

export const ALBEDO = { id: 'albedo-1', channel: 'albedo' as const, blobKey: 'pictures/albedo-1.png', width: 1024, height: 1024, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake' as const, setId: 's0' } };
export const MATERIALS = [{ materialIndex: 0, materialName: 'Body' }];

export const inputs = (patch: Partial<MaskRunInputs> = {}): MaskRunInputs => ({
  projectId: 'p1',
  prompt: 'a worn chest',
  provider: 'gemini',
  modelId: 'nano-banana',
  resolutionKey: '1K',
  sizePx: 1024,
  atlasSizePx: 2048,
  quality: 'minimal',
  describe: { provider: 'openai', modelId: 'gpt-6-luna' },
  describeLevel: 'none',
  enhancerImageMaxPx: 1024,
  materials: MATERIALS,
  ...patch,
});

interface HarnessPatch {
  engine?: Partial<MaskRunDeps['engine']>;
  store?: Partial<MaskRunDeps['store']>;
  keys?: Partial<MaskRunDeps['keys']>;
  describeReplies?: (() => Promise<unknown>)[]; // one per describe call; the last repeats
  image?: () => Promise<unknown>;
  loadVectors?: MaskRunDeps['matching']['loadVectors'];
  signal?: AbortSignal;
  albedo?: typeof ALBEDO | null;
}

// A fake provider, engine, store, key source and package prompt, with every call recorded in `log`.
export function maskHarness(patch: HarnessPatch = {}) {
  const log: string[] = [];
  const saved = new Map<string, { maskPlan?: { matches?: unknown[] } }>();
  const blobs = new Map<string, Blob>();
  const describeCalls: { request: { model: string; prompt: string; image: Blob; level: string | null }; key: string }[] = [];
  const generateCalls: { prompt: string; images: Blob[]; references: Blob[]; model: string }[] = [];
  const matchWrites: { setId: string; matches: unknown[] }[] = [];
  const session = { dispose: vi.fn() };
  const bitmaps: { close: ReturnType<typeof vi.fn> }[] = [];
  const replies = patch.describeReplies ?? [async () => ({ ok: true, value: COMPONENTS_JSON })];
  let describeIndex = 0;
  const albedo = patch.albedo === undefined ? ALBEDO : patch.albedo;
  const project = { pictures: albedo === null ? [] : [albedo], slots: albedo === null ? [] : MATERIALS.map((material) => ({ ...material, channel: 'albedo' as const, pictureId: albedo.id })) };
  const deps = {
    renderer: {} as MaskRunDeps['renderer'],
    model: {} as MaskRunDeps['model'],
    engine: {
      chooseCameras: vi.fn(() => ({ ok: true, value: selection })),
      captureAtlas: vi.fn(async () => {
        log.push('capture');
        return { ok: true, value: captured };
      }),
      captureLabelledSheet: vi.fn(async () => ({ ok: true, value: new Blob(['sheet-bytes'], { type: 'image/png' }) })),
      validateReturned: vi.fn(async () => {
        log.push('validate');
        return { ok: true, value: returnedRecord };
      }),
      createSession: vi.fn(async () => {
        log.push('createSession');
        return { ok: true, value: session };
      }),
      createDefaultLayerValues: () => ({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }),
      ...patch.engine,
    },
    createImageGenerator: vi.fn(() => ({
      generate: async (request: { prompt: string; images: Blob[]; references: Blob[]; model: string }) => {
        log.push('generate');
        generateCalls.push(request);
        return patch.image ? patch.image() : { ok: true, value: { blob: new Blob(['png'], { type: 'image/png' }), mimeType: 'image/png' } };
      },
    })),
    createPromptEnhancer: vi.fn(() => ({
      enhance: async (request: { model: string; prompt: string; image: Blob; level: string | null }, ctx: { apiKey: string }) => {
        log.push('describe');
        describeCalls.push({ request, key: ctx.apiKey });
        const reply = replies[Math.min(describeIndex, replies.length - 1)]!;
        describeIndex += 1;
        return reply();
      },
    })),
    keys: {
      ensureUnlocked: vi.fn(async () => {
        log.push('unlock');
        return { ok: true, value: undefined };
      }),
      resolveKey: async (provider: 'gemini' | 'openai') => resolved(KEYS[provider]),
      ...patch.keys,
    },
    store: {
      loadProject: vi.fn(async () => ({ ok: true, value: project })),
      readBlob: vi.fn(async () => new Blob(['albedo-bytes'], { type: 'image/png' })),
      saveSet: vi.fn(async (_projectId: string, set: { id: string }) => {
        log.push('saveSet');
        saved.set(set.id, set as never);
        return { ok: true, value: undefined };
      }),
      writeBlob: vi.fn(async (_projectId: string, key: string, blob: Blob) => {
        log.push('writeBlob');
        blobs.set(key, blob);
        return { ok: true, value: undefined };
      }),
      deleteSet: vi.fn(async (setId: string) => {
        log.push('deleteSet');
        saved.delete(setId);
        return { ok: true, value: undefined };
      }),
      saveMaskMatches: vi.fn(async (setId: string, matches: unknown[]) => {
        matchWrites.push({ setId, matches });
        return { ok: true, value: undefined };
      }),
      ...patch.store,
    },
    ensureMasksPackage: vi.fn(async () => {
      log.push('package');
    }),
    matching: {
      loadTable: async () => (await import('../../../src/materialMasks/table/baseMaterials')).parseBaseMaterials({ 'Oak Wood': [0.7, 0, [120, 80, 40]], Steel: [0.3, 1, [190, 190, 195]] }),
      ...(patch.loadVectors === undefined ? {} : { loadVectors: patch.loadVectors }),
    },
    decodeImage: vi.fn(async () => {
      const bitmap = { close: vi.fn() };
      bitmaps.push(bitmap);
      return bitmap;
    }),
    waitForPaint: vi.fn(async () => undefined),
    report: vi.fn(),
    onSheetCaptured: vi.fn(),
    onComponents: vi.fn(),
    onAtlasCaptured: vi.fn(),
    onImageReturned: vi.fn(),
    signal: patch.signal ?? new AbortController().signal,
    newId: vi.fn(() => 'set-1'),
    now: () => new Date('2026-11-20T10:00:00.000Z'),
  };
  return { deps: deps as unknown as MaskRunDeps, raw: deps, log, saved, blobs, describeCalls, generateCalls, matchWrites, session, bitmaps };
}

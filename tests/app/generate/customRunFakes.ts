import { vi } from 'vitest';
import type { CustomGenerateDeps, CustomGenerateInputs } from '../../../src/app/generate/customTypes';
import type { CustomPlanRecord, GenerateRequest, SheetSettings } from '../../../src/generation';
import { fitAuxGrid, fitSheet } from '../../../src/projection/engine';
import { resolved } from '../../keys/fakeResolveKey';
import type { CameraRecord, ProjectionSession, RigCameraRecord, SelectionResult, SnapshotOptions } from '../../../src/projection/engine';

// Fake providers, engine and store for the custom flow tests. Pictures are named: a captured sheet's png holds "<kind>:<camera ids>", the
// image a model returns for it holds "img:<that name>", so a test can tell which sheet a call belongs to.

export const OPENAI: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
export const GEMINI: SheetSettings = { provider: 'gemini', modelId: 'gemini-image', resolutionKey: '1K', quality: null };
export const AUX_VIEWS = 10;

export const planOf = (cameras: number[][], aux: SheetSettings | null = OPENAI, settings: SheetSettings = OPENAI): CustomPlanRecord => ({ sheets: cameras.map((c) => ({ cameras: c, settings })), aux: aux === null ? null : { settings: aux } });
export const labelOf = async (blob: Blob): Promise<string> => blob.text();

const rig = (id: string) => ({ id, role: id.startsWith('core') ? 'core' : 'aux', name: id }) as unknown as RigCameraRecord;

export interface RunOptions {
  failValidationOf?: string[]; // sheet names whose returned image is rejected
  failGenerationOf?: string[]; // sheet names whose model call fails
  refuseGenerationOf?: string[]; // sheet names whose model call is refused for good (moderation, not retryable)
  missingKeys?: string[];
  locked?: boolean;
  gate?: (label: string) => Promise<void> | undefined; // held before a model call answers
  saveFails?: boolean;
  onCapture?: (label: string) => void; // called while a sheet is being captured
  enhancerGate?: () => Promise<void> | undefined; // held before the enhancer answers
  scaleImage?: CustomGenerateDeps['scaleImage'];
  maxTextureSize?: number; // the graphics card's limit (default: large)
  listCanvases?: CustomGenerateDeps['models']['listCanvases'];
  getKey?: (provider: string) => string | null; // overrides missingKeys: lets a test change the vault mid-run
}

export function makeRun(options: RunOptions = {}) {
  const calls = {
    requests: [] as { label: string; request: GenerateRequest }[],
    captures: [] as { label: string; imageIndex: number; options: SnapshotOptions | undefined; renderCanvas: { width: number; height: number } }[],
    chooseOptions: [] as unknown[],
    enhancer: [] as unknown[],
    log: [] as string[],
    reported: [] as [string, number][],
    captured: [] as number[],
    returned: [] as number[],
    enhancedPrompts: [] as string[],
    abort: undefined as AbortController | undefined,
  };
  const controller = new AbortController();
  calls.abort = controller;
  const session = { dispose: vi.fn() } as unknown as ProjectionSession;

  const deps = {
    renderer: { capabilities: { maxTextureSize: options.maxTextureSize ?? 16384 } } as CustomGenerateDeps['renderer'],
    model: {} as CustomGenerateDeps['model'],
    engine: {
      chooseCameras: vi.fn((_renderer: unknown, _model: unknown, chooseOptions: { minAux?: number }) => {
        calls.chooseOptions.push(chooseOptions);
        const aux = chooseOptions.minAux ?? 0;
        const auxIds = Array.from({ length: aux }, (_, i) => `aux-${i}`);
        return {
          ok: true,
          value: {
            selection: { options: chooseOptions, auxCameraIds: auxIds, requiredAuxCount: aux, baseCoveragePct: 80, finalCoveragePct: 95 },
            cameras: [...[0, 1, 2, 3, 4, 5].map((i) => rig(`core-${i}`)), ...auxIds.map(rig)],
          } as unknown as SelectionResult,
        };
      }),
      measureTrimRects: vi.fn(() => ({ ok: true, value: [0, 1, 2, 3, 4, 5].map(() => ({ x: 0.25, y: 0.1, w: 0.5, h: 0.8 })) })),
      fitSheet,
      fitAuxGrid,
      captureSheet: vi.fn(async (_renderer: unknown, _model: unknown, sheet: { cameras: RigCameraRecord[]; trims: { x: number; y: number; w: number; h: number }[]; fit: { canvas: { width: number; height: number }; renderCanvas: { width: number; height: number } }; kind: 'core' | 'aux'; imageIndex: number }, _hooks: unknown, snapshotOptions?: SnapshotOptions) => {
        const label = `${sheet.kind}:${sheet.cameras.map((camera) => camera.id).join(',')}`;
        calls.captures.push({ label, imageIndex: sheet.imageIndex, options: snapshotOptions, renderCanvas: sheet.fit.renderCanvas });
        options.onCapture?.(label);
        return {
          ok: true,
          value: {
            png: new Blob([label], { type: 'image/png' }),
            cameras: sheet.cameras.map((camera, i) => ({ ...camera, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: sheet.trims[i] ?? { x: 0, y: 0, w: 1, h: 1 }, imageIndex: sheet.imageIndex }) as unknown as CameraRecord),
            canvas: sheet.fit.canvas,
            renderCanvas: sheet.fit.renderCanvas,
            kind: sheet.kind,
            squarePx: sheet.cameras.map(() => 100),
          },
        };
      }),
      validateReturned: vi.fn(async (blob: Blob, expected: { aspect: number }) => {
        const label = (await blob.text()).replace('img:', '');
        if (options.failValidationOf?.includes(label)) return { ok: false, error: { code: 'aspect-mismatch', message: 'The returned image is 100x100, which is not the 3:2 that was sent.' } };
        return { ok: true, value: { blobKey: 'x', sha256: `sha(${label})`, width: Math.round(100 * expected.aspect), height: 100, mime: 'image/png' } };
      }),
      createSession: vi.fn(async () => {
        calls.log.push('createSession');
        return { ok: true, value: session };
      }),
      createDefaultLayerValues: () => ({ v: [1, 1, 1, 1, 1, 1] }) as never,
    },
    models: { listCanvases: options.listCanvases ?? (() => [{ width: 1024, height: 1024 }, { width: 1536, height: 1024 }, { width: 1024, height: 1536 }]), sizeOf: () => 1024 },
    createImageGenerator: () => ({
      generate: async (request: GenerateRequest) => {
        const label = await labelOf(request.images[0]!);
        calls.requests.push({ label, request });
        await options.gate?.(label);
        if (options.failGenerationOf?.includes(label)) return { ok: false as const, error: { category: 'rate-limit' as const, retryable: true, message: 'Too many requests.' } };
        if (options.refuseGenerationOf?.includes(label)) return { ok: false as const, error: { category: 'moderation' as const, retryable: false, message: 'The image was refused.' } };
        return { ok: true as const, value: { blob: new Blob([`img:${label}`], { type: 'image/png' }), mimeType: 'image/png' } };
      },
    }),
    createPromptEnhancer: () => ({
      enhance: vi.fn(async (request: unknown) => {
        calls.enhancer.push(request);
        await options.enhancerGate?.();
        return { ok: true as const, value: 'a rusty steel object' };
      }),
    }),
    keys: {
      ensureUnlocked: vi.fn(async () => (options.locked ? { ok: false as const, error: { code: 'locked', message: 'The vault is locked.' } } : { ok: true as const, value: undefined })),
      resolveKey: async (provider: string) => resolved(options.getKey ? options.getKey(provider) : options.missingKeys?.includes(provider) ? null : 'secret'),
    },
    store: {
      writeBlob: vi.fn(async (_projectId: string, key: string) => {
        calls.log.push(`blob ${key}`);
        return { ok: true as const, value: undefined };
      }),
      saveSet: vi.fn(async () => {
        calls.log.push('record');
        return options.saveFails ? { ok: false as const, error: { code: 'storage-unavailable', message: 'offline' } } : { ok: true as const, value: undefined };
      }),
      deleteSet: vi.fn(async (setId: string) => {
        calls.log.push(`delete ${setId}`);
        return { ok: true as const, value: undefined };
      }),
      sweepOrphanSetFiles: vi.fn(async (_projectId: string, setId?: string) => {
        calls.log.push(`sweep ${setId}`);
        return { ok: true as const, value: { deleted: 0 } };
      }),
    },
    snapshotLook: () => ({ look: 'viewport' }) as never,
    decodeImage: async () => ({ close() {} }) as unknown as ImageBitmap,
    scaleImage: options.scaleImage ?? (async (image: Blob) => ({ ok: true as const, value: image })),
    fingerprintImage: async (image: Blob) => `fp(${await image.text()})`,
    waitForPaint: async () => undefined,
    report: (step: string, fraction: number) => calls.reported.push([step, fraction]),
    onEnhancedPrompt: (text: string) => calls.enhancedPrompts.push(text),
    onEnhancerSnapshot: vi.fn(),
    onSheetCaptured: (index: number) => calls.captured.push(index),
    onSheetReturned: (index: number) => calls.returned.push(index),
    signal: controller.signal,
    newId: () => 'set-1',
    now: () => new Date('2026-11-02T00:00:00.000Z'),
  } as unknown as CustomGenerateDeps;

  const inputs = (plan: CustomPlanRecord, over: Partial<CustomGenerateInputs> = {}): CustomGenerateInputs => ({
    projectId: 'p1',
    prompt: 'rusty steel',
    channel: 'albedo',
    references: [new Blob(['user-ref'], { type: 'image/png' })],
    plan,
    atlasRender: 'grey',
    tileBorder: true,
    enhancer: { provider: 'openai', modelId: 'gpt-6-astra' },
    enhancerLevel: null,
    enhancerImageMaxPx: 1024,
    referenceImageMaxPx: null,
    ...over,
  });
  return { deps, calls, inputs, session };
}

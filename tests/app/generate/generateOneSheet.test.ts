import { describe, expect, it, vi } from 'vitest';
import { generateOneSheet, type SheetCallContext, type SheetCallDeps } from '../../../src/app/generate/generateOneSheet';
import type { SheetJob, SheetProgress } from '../../../src/app/generate/customTypes';
import type { GenerateRequest } from '../../../src/generation';
import type { SheetFit } from '../../../src/projection/engine';
import { resolved } from '../../keys/fakeResolveKey';

const png = (name: string) => new Blob([name], { type: 'image/png' });
const fit = {
  canvas: { width: 1536, height: 1024 },
  renderCanvas: { width: 1024, height: 683 },
  tiles: [
    { index: 0, content: { x: 0, y: 0, w: 1, h: 1 }, cropRect: { x: 0, y: 0, w: 0.5, h: 1 }, squarePx: 600 },
    { index: 1, content: { x: 0, y: 0, w: 1, h: 1 }, cropRect: { x: 0.5, y: 0, w: 0.5, h: 1 }, squarePx: 600 },
  ],
} as unknown as SheetFit;
const job = (over: Partial<SheetJob> = {}): SheetJob => ({
  index: 1,
  kind: 'core',
  settings: { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' },
  cameras: [1, 3],
  fit,
  trims: [],
  expectedAspect: 1.5,
  ...over,
});
const context = (over: Partial<SheetCallContext> = {}): SheetCallContext => ({ description: 'rusty steel', channel: 'albedo', atlasRender: 'grey', references: [], leadCameras: null, ...over });

function setup(answer: 'ok' | 'provider-error' | 'wrong-aspect' = 'ok', keyed = true) {
  const requests: GenerateRequest[] = [];
  const generate = vi.fn(async (request: GenerateRequest) => {
    requests.push(request);
    if (answer === 'provider-error') return { ok: false as const, error: { category: 'rate-limit' as const, retryable: true, message: 'Too many requests.' } };
    return { ok: true as const, value: { blob: png('returned'), mimeType: 'image/png' } };
  });
  const returned: [number, Blob][] = [];
  const deps: SheetCallDeps = {
    models: { listCanvases: () => [], sizeOf: () => 1024 },
    createImageGenerator: () => ({ generate }),
    keys: { resolveKey: async () => resolved(keyed ? 'secret' : null) },
    engine: {
      validateReturned: vi.fn(async () => (answer === 'wrong-aspect' ? { ok: false as const, error: { code: 'aspect-mismatch' as const, message: 'The returned image is 1024x1024, which is not the 3:2 that was sent.' } } : { ok: true as const, value: { blobKey: 'k', sha256: 'abc', width: 1536, height: 1024, mime: 'image/png' } })),
    },
    signal: new AbortController().signal,
    onSheetReturned: (index, image) => returned.push([index, image.blob]),
  };
  return { deps, requests, generate, returned };
}
const progress = (over: Partial<SheetProgress> = {}): SheetProgress => ({ captured: { png: png('sheet') } as NonNullable<SheetProgress['captured']>, ...over });

describe('generateOneSheet', () => {
  it('custom R12 asks for the sheet canvas, its own model and the snapshot of its tiles', async () => {
    const { deps, requests } = setup();
    const result = await generateOneSheet(job(), progress(), context(), deps);
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ model: 'gpt-image-2.5-sunburst', canvas: { width: 1536, height: 1024 }, resolutionKey: '1K', sizePx: 1024, quality: 'low' });
    expect(await requests[0]!.images[0]!.text()).toBe('sheet');
  });

  it('custom R13 the lead receives the user references; a follow-up receives what it was given as its only reference', async () => {
    const lead = setup();
    await generateOneSheet(job({ index: 0 }), progress(), context({ references: [png('user-a'), png('user-b')] }), lead.deps);
    expect(await Promise.all(lead.requests[0]!.references.map((blob) => blob.text()))).toEqual(['user-a', 'user-b']);
    const follower = setup();
    await generateOneSheet(job(), progress(), context({ references: [png('lead-image')], leadCameras: [0] }), follower.deps);
    expect(await Promise.all(follower.requests[0]!.references.map((blob) => blob.text()))).toEqual(['lead-image']);
  });

  it('custom R14 the prompt names the tiles and, on a follow-up, the lead views', async () => {
    const { deps, requests } = setup();
    await generateOneSheet(job(), progress(), context({ references: [png('lead')], leadCameras: [0, 2] }), deps);
    const prompt = requests[0]!.prompt;
    expect(prompt).toContain('rusty steel');
    expect(prompt).toContain('left tile: the Right view');
    expect(prompt).toContain('right tile: the Left view');
    expect(prompt).toContain('Front and Back views');
  });

  it('custom R14 the aux sheet says its tiles are extra viewpoints', async () => {
    const { deps, requests } = setup();
    await generateOneSheet(job({ kind: 'aux', cameras: [] }), progress(), context({ references: [png('lead')], leadCameras: [0] }), deps);
    expect(requests[0]!.prompt).toContain('extra viewpoints');
  });

  it('custom R17 a wrong-shaped answer fails the sheet, names it and drops the returned image from the checkpoint', async () => {
    const { deps } = setup('wrong-aspect');
    const sheet = progress();
    const result = await generateOneSheet(job(), sheet, context(), deps);
    expect(result).toMatchObject({ ok: false, step: 'validate', error: { category: 'validation', retryable: true } });
    if (!result.ok) expect(result.error.message).toMatch(/^Image 2 \(Right, Left\): /);
    expect(sheet.returned).toBeUndefined();
    expect(sheet.image).toBeUndefined();
  });

  it('custom R17 the engine was asked for the aspect of the sheet canvas', async () => {
    const { deps } = setup();
    await generateOneSheet(job(), progress(), context(), deps);
    expect(deps.engine.validateReturned).toHaveBeenCalledWith(expect.any(Blob), { aspect: 1.5 });
  });

  it('custom R18 a provider failure keeps the category, names the sheet and leaves the checkpoint without an image', async () => {
    const { deps } = setup('provider-error');
    const sheet = progress();
    const result = await generateOneSheet(job(), sheet, context(), deps);
    expect(result).toMatchObject({ ok: false, step: 'generate', error: { category: 'rate-limit', retryable: true } });
    if (!result.ok) expect(result.error.message).toMatch(/^Image 2 \(Right, Left\): Too many requests/);
    expect(sheet.returned).toBeUndefined();
  });

  it('custom R19 a missing key for the sheet provider is a retryable auth failure before anything is sent (Retry asks to unlock again)', async () => {
    const { deps, generate } = setup('ok', false);
    const result = await generateOneSheet(job(), progress(), context(), deps);
    expect(result).toMatchObject({ ok: false, step: 'generate', error: { category: 'auth', retryable: true } });
    expect(generate).not.toHaveBeenCalled();
  });

  it('custom R19 a Retry on the same progress after the vault was unlocked asks the model and succeeds; locked again, it fails as auth once more and keeps the snapshot', async () => {
    let key: string | null = null;
    const { deps, generate } = setup();
    const withVault = { ...deps, keys: { resolveKey: async () => resolved(key) } };
    const sheet = progress();
    expect(await generateOneSheet(job(), sheet, context(), withVault)).toMatchObject({ ok: false, error: { category: 'auth', retryable: true } });
    expect(generate).not.toHaveBeenCalled();
    key = 'secret'; // the user unlocks for the Retry
    const retried = await generateOneSheet(job(), sheet, context(), withVault);
    expect(retried.ok).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);

    key = null; // locked again mid-run, before another sheet of the same kind starts
    const other = progress();
    expect(await generateOneSheet(job(), other, context(), withVault)).toMatchObject({ ok: false, error: { category: 'auth', retryable: true } });
    expect(other.captured).toBeDefined();
    expect(other.returned).toBeUndefined();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('custom R18 an image that arrives after Cancel is dropped: not kept, not reported', async () => {
    const controller = new AbortController();
    const { deps, returned } = setup();
    const generate = vi.fn(async () => {
      controller.abort();
      return { ok: true as const, value: { blob: png('late'), mimeType: 'image/png' } };
    });
    const sheet = progress();
    const result = await generateOneSheet(job(), sheet, context(), { ...deps, signal: controller.signal, createImageGenerator: () => ({ generate }) });
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(sheet.returned).toBeUndefined();
    expect(returned).toEqual([]);
  });

  it('custom R18 a sheet that already has a validated image is not requested again', async () => {
    const { deps, generate } = setup();
    const image = { blob: png('kept'), mimeType: 'image/png', record: { sha256: 's', width: 1, height: 1, mime: 'image/png' } };
    const result = await generateOneSheet(job(), progress({ image }), context(), deps);
    expect(result).toEqual({ ok: true, value: image });
    expect(generate).not.toHaveBeenCalled();
  });

  it('custom R18 a returned image kept from an earlier attempt is validated without a new request', async () => {
    const { deps, generate } = setup();
    const result = await generateOneSheet(job(), progress({ returned: { blob: png('earlier'), mimeType: 'image/png' } }), context(), deps);
    expect(result.ok).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });

  it('custom R27 the returned image is reported for the run log before it is validated', async () => {
    const { deps, returned } = setup('wrong-aspect');
    await generateOneSheet(job(), progress(), context(), deps);
    expect(returned.map(([index]) => index)).toEqual([1]);
  });
});

describe('generateOneSheet with its own prompt (mask-generation R21)', () => {
  it('mask-generation R21 a prompt in the context is sent as it is, with the snapshot as image 1 and no reference', async () => {
    const { deps, requests } = setup();
    const result = await generateOneSheet(job(), progress(), context({ prompt: 'Paint it #FF0000 steel.' }), deps);
    expect(result.ok).toBe(true);
    expect(requests[0]!.prompt).toBe('Paint it #FF0000 steel.');
    expect(requests[0]!.references).toEqual([]);
    expect(await requests[0]!.images[0]!.text()).toBe('sheet');
  });
});

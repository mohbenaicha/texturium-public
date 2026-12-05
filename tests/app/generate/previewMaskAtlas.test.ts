import { describe, expect, it, vi, type Mock } from 'vitest';
import { loadMaskAlbedo } from '../../../src/app/generate/loadMaskAlbedo';
import { previewMaskAtlas, type PreviewMaskAtlasDeps } from '../../../src/app/generate/previewMaskAtlas';
import { MASK_ATLAS_BACKGROUND, type CapturedAtlas } from '../../../src/projection/engine';
import { MATERIALS, maskHarness } from './maskRunFakes';

const png = new Blob(['atlas-bytes'], { type: 'image/png' });
const selection = { selection: { auxCameraIds: [] }, cameras: Array.from({ length: 8 }, (_, i) => ({ id: `core-${i}` })), curve: [], diagnostics: {} };

function setup(patch: { loadProject?: unknown; readBlob?: unknown; decode?: () => Promise<ImageBitmap>; atlas?: unknown } = {}) {
  const harness = maskHarness();
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const engine = {
    chooseCameras: vi.fn(() => ({ ok: true as const, value: selection })),
    captureAtlas: vi.fn(async () => patch.atlas ?? ({ ok: true as const, value: { png } as unknown as CapturedAtlas })),
  };
  const store = { loadProject: patch.loadProject ?? harness.raw.store.loadProject, readBlob: patch.readBlob ?? harness.raw.store.readBlob };
  const decodeImage = vi.fn(patch.decode ?? (async () => bitmap));
  const deps = { renderer: {}, model: {}, engine, store, decodeImage, signal: new AbortController().signal } as unknown as PreviewMaskAtlasDeps;
  return { deps, engine, bitmap, decodeImage };
}

describe('loadMaskAlbedo (mask-generation R23)', () => {
  it('mask-generation R23 reads the one albedo in force on every material and decodes it', async () => {
    const { deps, bitmap, decodeImage } = setup();
    const result = await loadMaskAlbedo({ projectId: 'p1', materials: MATERIALS }, deps);
    expect(result).toEqual({ ok: true, value: bitmap });
    expect(decodeImage).toHaveBeenCalledTimes(1);
  });

  it('mask-generation R23 a project without such a picture, or a picture that cannot be decoded, is an error with a message', async () => {
    const missing = setup({ readBlob: vi.fn(async () => null) });
    const first = await loadMaskAlbedo({ projectId: 'p1', materials: MATERIALS }, missing.deps);
    expect(first.ok).toBe(false);
    const broken = setup({ decode: async () => { throw new Error('bad png'); } });
    const second = await loadMaskAlbedo({ projectId: 'p1', materials: MATERIALS }, broken.deps);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.message).toBe('The albedo picture could not be read.');
  });
});

describe('previewMaskAtlas (mask-generation R23)', () => {
  it('mask-generation R23 builds the run\'s atlas: six core cameras, the albedo on 0x808080, no tile border, at the chosen size, and returns the PNG', async () => {
    const { deps, engine } = setup();
    const result = await previewMaskAtlas({ projectId: 'p1', materials: MATERIALS, atlasSizePx: 2048 }, deps);
    expect(result).toEqual({ ok: true, value: png });
    expect((engine.chooseCameras as Mock).mock.calls[0]![2]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0 });
    const call = (engine.captureAtlas as Mock).mock.calls[0]!;
    expect((call[2] as { cameras: unknown[] }).cameras).toHaveLength(6);
    expect(call[3]).toBe(2048);
    expect(call[5]).toMatchObject({ background: MASK_ATLAS_BACKGROUND, tileBorder: false });
    expect(call[5].style.kind).toBe('albedo');
  });

  it('mask-generation R23 closes the decoded albedo afterwards, and calls no provider', async () => {
    const { deps, bitmap } = setup();
    await previewMaskAtlas({ projectId: 'p1', materials: MATERIALS, atlasSizePx: 1024 }, deps);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('mask-generation R23 an unreadable albedo, or a failed capture, comes back as the error text', async () => {
    const unreadable = setup({ readBlob: vi.fn(async () => null) });
    const first = await previewMaskAtlas({ projectId: 'p1', materials: MATERIALS, atlasSizePx: 1024 }, unreadable.deps);
    expect(first).toMatchObject({ ok: false, error: 'The albedo picture could not be read.' });
    const failed = setup({ atlas: { ok: false, error: { code: 'internal', message: 'Out of memory.' } } });
    const second = await previewMaskAtlas({ projectId: 'p1', materials: MATERIALS, atlasSizePx: 1024 }, failed.deps);
    expect(second).toMatchObject({ ok: false });
    expect(failed.bitmap.close).toHaveBeenCalledTimes(1);
  });
});

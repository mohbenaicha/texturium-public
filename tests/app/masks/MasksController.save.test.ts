import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BakedMaps, type PixelImage } from '../../../src/materialMasks';
import { createMasksController, type MasksControllerPorts } from '../../../src/app/masks/MasksController';
import type { MaskPlan } from '../../../src/projects/records/maskPlanRecord';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const TABLE = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]], Wood: [0.7, 0, [120, 80, 40]] });
const SIZE = 4;
const PLAN: MaskPlan = {
  albedoPictureId: 'albedo-1', describeModelId: 'm', userPrompt: '',
  components: [{ id: 'c-body', name: 'Body', description: 'steel body', location: 'centre' }, { id: 'c-handle', name: 'Handle', description: 'wood', location: 'top' }],
  palette: paletteFor(2),
  matches: [{ material: 'Steel', top3: [], kind: 'embedding' }, { material: 'Wood', top3: [], kind: 'embedding' }],
};
const grey = (value: number): PixelImage => ({ width: SIZE, height: SIZE, channels: 1, data: new Uint8Array(SIZE * SIZE).fill(value) });
const bakeInput = { setLabels: new Uint8Array(SIZE * SIZE), hiddenTexels: null, startMaps: { rough: grey(255), metal: grey(0) } as BakedMaps, size: SIZE, plan: PLAN, setId: 'set-1' };

async function withMasks() {
  let ids = 0;
  const pictures: Array<{ id: string }> = [];
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    readBlob: vi.fn(async () => new Blob(['labels'])),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [...pictures], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_p: string, _b: Blob, input: { channel: string }) => {
      const id = `pic-${input.channel}-${++ids}`;
      pictures.push({ id });
      return { ok: true as const, value: { id } };
    }),
    rewriteGeneratedPicture: vi.fn<(project: string, id: string, png: Blob) => Promise<{ ok: true; value: undefined } | { ok: false; error: { code: string; message: string } }>>(async () => ({ ok: true, value: undefined })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  const encodeGrey = vi.fn(async () => new Blob(['png']));
  const ports: MasksControllerPorts = {
    store: store as never, projectId: 'p', materials: () => [{ materialIndex: 0, materialName: 'M0' }], newId: () => `id-${++ids}`, now: () => 7, loadTable: async () => TABLE, matchNow: async () => null,
    bake: (async () => ({ rough: grey(10), metal: grey(20) })) as never,
    bakeMaps: async ({ maps }) => Object.fromEntries(maps.map((which) => [which, grey(which === 'rough' ? 111 : 222)])) as Partial<BakedMaps>,
    encodeGrey, decodeLabels: async () => new Uint8Array(SIZE * SIZE), loadGrey: async () => grey(100),
  };
  const controller = createMasksController(ports);
  expect(await controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
  const roughId = controller.state()!.record.roughPictureId!;
  const metalId = controller.state()!.record.metalPictureId!;
  for (const spy of [store.saveMasks, store.saveGeneratedPicture, store.rewriteGeneratedPicture, store.loadProject, encodeGrey]) spy.mockClear();
  return { controller, store, encodeGrey, pictures, roughId, metalId };
}

const edit = async (answer: Promise<boolean>): Promise<boolean> => {
  await vi.advanceTimersByTimeAsync(0);
  return answer;
};

describe('the saver writes only the pictures that changed (mask-bake-session R11)', () => {
  it('mask-bake-session R11 a Roughness edit then the idle save writes one picture, the roughness one, and the record', async () => {
    const h = await withMasks();
    expect(await edit(h.controller.editRows([0], { rough: 0.9 }))).toBe(true);
    await vi.advanceTimersByTimeAsync(2100);
    expect(h.store.rewriteGeneratedPicture).toHaveBeenCalledTimes(1);
    expect(h.store.rewriteGeneratedPicture.mock.calls[0]![1]).toBe(h.roughId);
    expect(h.encodeGrey).toHaveBeenCalledTimes(1);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R11 a Metalness edit then the idle save writes the metal picture only', async () => {
    const h = await withMasks();
    await edit(h.controller.editRows([1], { metal: 0.5 }));
    await vi.advanceTimersByTimeAsync(2100);
    expect(h.store.rewriteGeneratedPicture.mock.calls.map((call) => call[1])).toEqual([h.metalId]);
  });

  it('mask-bake-session R11 a flush with nothing flagged and both pictures in the project writes nothing and answers true', async () => {
    const h = await withMasks();
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled();
    expect(h.store.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(h.encodeGrey).not.toHaveBeenCalled();
    expect(h.store.saveMasks).not.toHaveBeenCalled();
  });

  it('mask-bake-session R11 a picture the user deleted and no edit flagged is recreated at a flush, and the record takes its new id', async () => {
    const h = await withMasks();
    h.pictures.splice(h.pictures.findIndex((picture) => picture.id === h.metalId), 1);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.saveGeneratedPicture).toHaveBeenCalledTimes(1);
    expect((h.store.saveGeneratedPicture.mock.calls[0] as unknown as [string, Blob, { channel: string }])[2].channel).toBe('metal');
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled();
    expect(h.controller.state()!.record.metalPictureId).not.toBe(h.metalId);
    expect(h.controller.state()!.record.roughPictureId).toBe(h.roughId);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R11 an edit made while a write runs keeps its flag and gets its own save', async () => {
    const h = await withMasks();
    let release: () => void = () => undefined;
    h.store.rewriteGeneratedPicture.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve({ ok: true, value: undefined }))));
    await edit(h.controller.editRows([0], { rough: 0.9 }));
    await vi.advanceTimersByTimeAsync(2100); // the first save starts and waits in its write
    await edit(h.controller.editRows([0], { rough: 0.8 })); // flagged again during the write
    release();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2100);
    expect(h.store.rewriteGeneratedPicture).toHaveBeenCalledTimes(2);
    expect(h.store.rewriteGeneratedPicture.mock.calls.map((call) => call[1])).toEqual([h.roughId, h.roughId]);
  });

  it('mask-bake-session R11 a failed write restores the flag so the next save retries it', async () => {
    const h = await withMasks();
    h.store.rewriteGeneratedPicture.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } });
    await edit(h.controller.editRows([0], { rough: 0.9 }));
    expect(await h.controller.flush()).toBe(false);
    expect(h.store.rewriteGeneratedPicture).toHaveBeenCalledTimes(1);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.rewriteGeneratedPicture).toHaveBeenCalledTimes(2);
    expect(h.store.rewriteGeneratedPicture.mock.calls[1]![1]).toBe(h.roughId);
  });

  it('mask-bake-session R11 a Bake writes both pictures and clears both flags, so a save after it writes nothing', async () => {
    const h = await withMasks();
    await edit(h.controller.editRows([0], { rough: 0.9 }));
    expect(await h.controller.bake({ ...bakeInput, setId: 'set-2' })).toEqual({ ok: true, value: undefined });
    expect(h.store.rewriteGeneratedPicture.mock.calls.map((call) => call[1])).toEqual([h.roughId, h.roughId, h.metalId]); // the Bake first flushes the pending roughness edit (mask-mode R14), then rewrites both pictures
    h.store.rewriteGeneratedPicture.mockClear();
    h.store.saveGeneratedPicture.mockClear();
    await vi.advanceTimersByTimeAsync(2100);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled();
    expect(h.store.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('mask-bake-session R11 an edit no bake reads (equal bake input) saves the record and writes no picture', async () => {
    const h = await withMasks();
    const row = h.controller.state()!.record.core.rows[0]!;
    await edit(h.controller.editRows([0], { material: row.material }));
    await vi.advanceTimersByTimeAsync(2100);
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled();
    expect(h.encodeGrey).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NONE_LABEL, paletteFor, parseBaseMaterials, type BakedMaps, type PixelImage } from '../../../src/materialMasks';
import { createMasksController, type MasksControllerPorts } from '../../../src/app/masks/MasksController';
import type { MaskPlan } from '../../../src/projects/records/maskPlanRecord';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const TABLE = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]], Wood: [0.7, 0, [120, 80, 40]], Glass: [0.1, 0, [200, 200, 220]] });
const SIZE = 4;
const N = NONE_LABEL;
const grey = (value: number): PixelImage => ({ width: SIZE, height: SIZE, channels: 1, data: new Uint8Array(SIZE * SIZE).fill(value) });
const planOf = (names: string[], patch: Partial<MaskPlan> = {}): MaskPlan => ({
  albedoPictureId: 'albedo-1', describeModelId: 'm', userPrompt: '',
  components: names.map((id) => ({ id, name: `part ${id}`, description: `d ${id}`, location: 'l' })),
  palette: paletteFor(names.length),
  matches: names.map((_, k) => ({ material: ['Steel', 'Wood', 'Glass'][k % 3]!, top3: [], kind: 'embedding' as const })),
  ...patch,
});
const maps = (rough: number, metal: number): BakedMaps => ({ rough: grey(rough), metal: grey(metal) });

function ports(overrides: Partial<MasksControllerPorts> = {}) {
  let ids = 0;
  const written: { labels?: Uint8Array } = {};
  const stored: { id: string }[] = []; // the pictures saved so far, as the project lists them
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    readBlob: vi.fn(async () => new Blob(['labels'])),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [...stored], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_p: string, _b: Blob, input: { channel: string }) => {
      const id = `pic-${input.channel}`;
      if (!stored.some((picture) => picture.id === id)) stored.push({ id });
      return { ok: true as const, value: { id } };
    }),
    rewriteGeneratedPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  const bake = vi.fn(async (...args: unknown[]): Promise<BakedMaps> => (args.length >= 0 ? maps(10, 20) : maps(0, 0)));
  const base: MasksControllerPorts = {
    store: store as never,
    projectId: 'p',
    materials: () => [{ materialIndex: 0, materialName: 'M0' }],
    newId: () => `id-${++ids}`,
    now: () => 7,
    loadTable: async () => TABLE,
    matchNow: async () => null,
    bake: bake as never,
    encodeGrey: vi.fn(async (image: PixelImage) => {
      written.labels = image.data;
      return new Blob(['png']);
    }) as never,
    decodeLabels: async () => written.labels ?? new Uint8Array(SIZE * SIZE).fill(N),
    loadGrey: async () => grey(100),
  };
  return { store, bake, written, ports: { ...base, ...overrides } as MasksControllerPorts };
}
const START = { rough: grey(77), metal: grey(33) };
const setLabels = (touch: Record<number, number>): Uint8Array => {
  const labels = new Uint8Array(SIZE * SIZE).fill(N);
  for (const [at, label] of Object.entries(touch)) labels[Number(at)] = label;
  return labels;
};
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
};

async function bakeInto(controller: ReturnType<typeof createMasksController>, plan: MaskPlan, labels: Uint8Array, setId: string, extra: { hiddenTexels?: Uint8Array | null } = {}) {
  const pending = controller.bake({ setLabels: labels, hiddenTexels: extra.hiddenTexels ?? null, startMaps: START, size: SIZE, plan, setId });
  await flush();
  return pending;
}

describe('MasksController.bake merges by component id (mask-mode R11-R14, R25)', () => {
  it('mask-mode R11 a first bake keeps the no-mask texels at 255 in the stored labels and the record carries the plan ids', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    expect(await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1')).toEqual({ ok: true, value: undefined });
    const state = controller.state()!;
    expect(state.record.componentIds).toEqual(['a', 'b']);
    expect(state.record.core.rows).toHaveLength(2);
    expect([...h.written.labels!.slice(0, 3)]).toEqual([0, 1, N]);
  });

  it('mask-mode R14 the maps are baked on top of the start maps, so a no-mask texel is the start pixel', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0 }), 'set-1');
    const input = h.bake.mock.calls[0]![0] as { labels: PixelImage; base?: BakedMaps };
    expect(input.labels.data[5]).toBe(N);
    expect(input.base?.rough.data[5]).toBe(77);
    expect(input.base?.metal.data[5]).toBe(33);
  });

  it('mask-mode R13 a second bake of another set appends its rows, keeps the first rows and the owned pictures, and takes the latest set id and source albedo', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    expect(h.store.saveGeneratedPicture).toHaveBeenCalledTimes(2);
    await bakeInto(controller, planOf(['c'], { albedoPictureId: 'albedo-2' }), setLabels({ 4: 0 }), 'set-2');
    const record = controller.state()!.record;
    expect(record.componentIds).toEqual(['a', 'b', 'c']);
    expect(record.core.rows.map((row) => row.label)).toEqual([0, 1, 2]);
    expect(record.core.palette).toHaveLength(3);
    expect(record.setId).toBe('set-2');
    expect(record.albedoPictureId).toBe('albedo-2');
    expect(record.roughPictureId).toBe('pic-rough');
    expect(h.store.saveGeneratedPicture).toHaveBeenCalledTimes(2); // no new owned pictures: the existing two are rewritten
    expect(h.written.labels![0]).toBe(0);
    expect(h.written.labels![4]).toBe(2);
  });

  it('mask-mode R11 re-baking the same set replaces its own components: the same rows, no appended copies', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    expect(controller.state()!.record.componentIds).toEqual(['a', 'b']);
    expect(controller.state()!.record.core.rows).toHaveLength(2);
  });

  it('mask-mode R12 a replaced row keeps the user\'s edited roughness', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    controller.editRows([0], { rough: 0.9 });
    await flush();
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    expect(controller.state()!.record.core.rows[0]!.rough).toBe(0.9);
  });

  it('mask-mode R14 an edit rebakes on the maps the last bake made, so texels with no mask keep their pixels', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0 }), 'set-1');
    const first = (await h.bake.mock.results[0]!.value) as BakedMaps;
    controller.editRows([0], { rough: 0.9 });
    await flush();
    const edit = h.bake.mock.calls[1]![0] as { base?: BakedMaps };
    expect(edit.base).toEqual({ rough: first.rough, metal: first.metal });
  });

  it('mask-mode R14 an edit after a reload starts from the owned pictures as stored, not from nothing', async () => {
    const stored = { rough: grey(55), metal: grey(11) };
    const loadOwnedMaps = vi.fn(async () => stored);
    const h = ports({ loadOwnedMaps });
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0 }), 'set-1');
    const record = controller.state()!.record;
    controller.dispose();
    const reloaded = createMasksController(h.ports);
    await reloaded.load(record);
    reloaded.editRows([0], { rough: 0.9 });
    await flush();
    expect(loadOwnedMaps).toHaveBeenCalledWith({ rough: record.roughPictureId, metal: record.metalPictureId }, SIZE);
    const edit = h.bake.mock.calls.at(-1)![0] as { base?: BakedMaps };
    expect(edit.base).toBe(stored);
  });

  it('mask-mode R14 owned pictures that cannot be read leave the edit with no start rather than failing it', async () => {
    const h = ports({ loadOwnedMaps: async () => null });
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0 }), 'set-1');
    const record = controller.state()!.record;
    controller.dispose();
    const reloaded = createMasksController(h.ports);
    await reloaded.load(record);
    reloaded.editRows([0], { rough: 0.9 });
    await flush();
    const edit = h.bake.mock.calls.at(-1)![0] as { base?: BakedMaps };
    expect(edit.base).toBeUndefined();
    expect(reloaded.state()!.record.core.rows[0]!.rough).toBe(0.9);
  });

  it('mask-mode R14 a merge keeps the feather the user set', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0 }), 'set-1');
    controller.setFeather(3);
    await flush();
    await bakeInto(controller, planOf(['c']), setLabels({ 4: 0 }), 'set-2');
    expect(controller.state()!.record.core.feather).toBe(3);
  });

  it('mask-mode R11 a texel under a hidden triangle keeps its label', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    const hidden = new Uint8Array(SIZE * SIZE);
    hidden[1] = 1;
    await bakeInto(controller, planOf(['b2']), setLabels({ 0: 0, 1: 0 }), 'set-2', { hiddenTexels: hidden });
    expect(h.written.labels![0]).toBe(2);
    expect(h.written.labels![1]).toBe(1); // hidden: not rewritten
  });

  it('mask-mode R25 with replaceCurrent the record is replaced: only the set rows, new owned pictures, hidden texels cleared', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    await bakeInto(controller, planOf(['a', 'b']), setLabels({ 0: 0, 1: 1 }), 'set-1');
    await bakeInto(controller, planOf(['z1', 'z2'], { replaceCurrent: true }), setLabels({ 8: 0 }), 'set-2');
    const record = controller.state()!.record;
    expect(record.componentIds).toEqual(['z1', 'z2']);
    expect(h.store.saveGeneratedPicture).toHaveBeenCalledTimes(4);
    expect(h.written.labels![0]).toBe(N);
    expect(h.written.labels![8]).toBe(0);
  });

  it('mask-mode R13 more than 32 components are refused with the exact text and nothing is written', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    const ten = (prefix: string) => planOf(Array.from({ length: 10 }, (_, k) => `${prefix}${k}`));
    await bakeInto(controller, ten('a'), setLabels({ 0: 0 }), 's1');
    await bakeInto(controller, ten('b'), setLabels({ 1: 0 }), 's2');
    await bakeInto(controller, ten('c'), setLabels({ 2: 0 }), 's3');
    expect(controller.state()!.record.core.rows).toHaveLength(30);
    const writes = h.store.saveMasks.mock.calls.length;
    const refused = await bakeInto(controller, ten('d'), setLabels({ 3: 0 }), 's4');
    expect(refused).toEqual({ ok: false, error: 'Too many materials: 30 + 10 is more than 32. Turn on Replace current masks.' });
    expect(h.store.saveMasks.mock.calls.length).toBe(writes);
    expect(controller.state()!.record.core.rows).toHaveLength(30);
  });

  it('mask-mode R13 components 11 to 32 get the generated record colours', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    const ten = (prefix: string) => planOf(Array.from({ length: 10 }, (_, k) => `${prefix}${k}`));
    await bakeInto(controller, ten('a'), setLabels({ 0: 0 }), 's1');
    await bakeInto(controller, planOf(['x', 'y']), setLabels({ 1: 0 }), 's2');
    const palette = controller.state()!.record.core.palette;
    expect(palette).toHaveLength(12);
    expect(new Set(palette.map((entry) => entry.hex)).size).toBe(12);
    expect(palette.map((entry) => entry.label)).toEqual(Array.from({ length: 12 }, (_, k) => k));
  });
});

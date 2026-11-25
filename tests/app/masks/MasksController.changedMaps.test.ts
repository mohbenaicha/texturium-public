import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BakedMaps, type MapName, type PixelImage } from '../../../src/materialMasks';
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
const START: BakedMaps = { rough: grey(255), metal: grey(0) };
const bakeInput = { setLabels: new Uint8Array(SIZE * SIZE), hiddenTexels: null, startMaps: START, size: SIZE, plan: PLAN, setId: 'set-1' };

type BakeMapsInput = Parameters<NonNullable<MasksControllerPorts['bakeMaps']>>[0];

function makePorts(overrides: Partial<MasksControllerPorts> = {}) {
  let ids = 0;
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    readBlob: vi.fn(async () => new Blob(['labels'])),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_p: string, _b: Blob, input: { channel: string }) => ({ ok: true as const, value: { id: `pic-${input.channel}` } })),
    rewriteGeneratedPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  const bake = vi.fn(async () => ({ rough: grey(10), metal: grey(20) }));
  const bakeMaps = vi.fn(async ({ maps }: BakeMapsInput) => Object.fromEntries(maps.map((which) => [which, grey(which === 'rough' ? 111 : 222)])) as Partial<BakedMaps>);
  const ports: MasksControllerPorts = {
    store: store as never, projectId: 'p', materials: () => [{ materialIndex: 0, materialName: 'M0' }], newId: () => `id-${++ids}`, now: () => 7, loadTable: async () => TABLE, matchNow: async () => null,
    bake: bake as never, bakeMaps, encodeGrey: async () => new Blob(['png']), decodeLabels: async () => new Uint8Array(SIZE * SIZE), loadGrey: async () => grey(100), ...overrides,
  };
  return { ports, store, bake, bakeMaps };
}

async function withMasks() {
  const h = makePorts();
  const controller = createMasksController(h.ports);
  expect(await controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
  h.bake.mockClear();
  const shown: Array<{ maps: BakedMaps; changed: readonly MapName[] | undefined }> = [];
  controller.onMaps((maps, changed) => shown.push({ maps, changed }));
  return { ...h, controller, shown };
}

/** Starts an edit, lets the queue run, and gives the answer. */
async function settled(answer: Promise<boolean>): Promise<boolean> {
  await vi.advanceTimersByTimeAsync(0);
  return answer;
}

describe('MasksController edits bake only the changed maps (mask-bake-session R4)', () => {
  it('mask-bake-session R4 a Roughness edit bakes the roughness map only and the metal map keeps its bytes', async () => {
    const h = await withMasks();
    expect(await settled(h.controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(1);
    expect(h.bakeMaps.mock.calls[0]![0].maps).toEqual(['rough']);
    expect(h.bake).not.toHaveBeenCalled();
    expect(h.shown).toHaveLength(1);
    expect(h.shown[0]!.maps.rough.data[0]).toBe(111);
    expect(h.shown[0]!.maps.metal.data[0]).toBe(20); // the Bake's metal map, not baked again
    expect(h.shown[0]!.changed).toEqual(['rough']);
  });

  it('mask-bake-session R4 a Metalness edit bakes the metal map only', async () => {
    const h = await withMasks();
    expect(await settled(h.controller.editRows([1], { metal: 0.5 }))).toBe(true);
    expect(h.bakeMaps.mock.calls[0]![0].maps).toEqual(['metal']);
    expect(h.shown[0]!.maps.rough.data[0]).toBe(10);
    expect(h.shown[0]!.maps.metal.data[0]).toBe(222);
  });

  it('mask-bake-session R4 a Feather edit names both maps', async () => {
    const h = await withMasks();
    expect(await settled(h.controller.setFeather(3))).toBe(true);
    expect(h.bakeMaps.mock.calls[0]![0].maps).toEqual(['rough', 'metal']);
    expect(h.shown[0]!.changed).toEqual(['rough', 'metal']);
  });

  it('mask-bake-session R4 edits merged into one bake name the union of their maps', async () => {
    const h = await withMasks();
    let finish: (value: Partial<BakedMaps>) => void = () => undefined;
    h.bakeMaps.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const first = h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    const second = h.controller.editRows([1], { metal: 0.5 });
    const third = h.controller.editRows([0], { rough: 0.8 });
    finish({ rough: grey(1) });
    expect(await settled(first)).toBe(true);
    expect(await settled(Promise.all([second, third]).then((both) => both.every(Boolean)))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(2);
    expect([...h.bakeMaps.mock.calls[1]![0].maps].sort()).toEqual<MapName[]>(['metal', 'rough']);
  });

  it('mask-bake-session R4 edits merged into one bake that return to the earlier value (A to B to A) make no bake, answer true and show nothing more', async () => {
    const h = await withMasks();
    let finish: (value: Partial<BakedMaps>) => void = () => undefined;
    h.bakeMaps.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const first = h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    const toB = h.controller.editRows([0], { rough: 0.5 });
    const backToA = h.controller.editRows([0], { rough: 0.9 }); // merged after the first bake lands at 0.9: 0.9 -> 0.5 -> 0.9
    finish({ rough: grey(1) });
    expect(await settled(first)).toBe(true);
    expect(await settled(Promise.all([toB, backToA]).then((both) => both.every(Boolean)))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(1);
    expect(h.shown).toHaveLength(1);
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.9);
  });

  it('mask-bake-session R4 an edit that changes nothing the bake reads makes no bake, shows nothing and answers true', async () => {
    const h = await withMasks();
    const before = h.controller.state()!.record.core.rows[0]!;
    expect(await settled(h.controller.editRows([0], { rough: before.rough }))).toBe(true);
    expect(h.bakeMaps).not.toHaveBeenCalled();
    expect(h.bake).not.toHaveBeenCalled();
    expect(h.shown).toHaveLength(0);
  });

  it('mask-bake-session R4 a failed bake of the changed maps keeps the shown maps and answers false', async () => {
    const h = await withMasks();
    h.bakeMaps.mockRejectedValueOnce(new Error('worker failed'));
    expect(await settled(h.controller.editRows([0], { rough: 0.9 }))).toBe(false);
    expect(h.shown).toHaveLength(0);
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.3);
  });

  it('mask-bake-session R12 an edit with no start maps (pictures that cannot be read) bakes both maps with no base through the full bake, as today', async () => {
    const h = makePorts({ loadOwnedMaps: async () => null });
    const first = createMasksController(h.ports);
    await first.bake(bakeInput);
    const record = first.state()!.record;
    first.dispose();
    h.bake.mockClear();
    const reloaded = createMasksController(h.ports);
    await reloaded.load(record);
    expect(await settled(reloaded.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.bakeMaps).not.toHaveBeenCalled();
    const input = h.bake.mock.calls[0] as unknown as [{ base?: BakedMaps }];
    expect(input[0].base).toBeUndefined();
  });
});

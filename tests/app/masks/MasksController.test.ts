import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BakedMaps, type MaskRow, type PixelImage } from '../../../src/materialMasks';
import { createMasksController, type MasksControllerPorts } from '../../../src/app/masks/MasksController';
import type { MaskPlan } from '../../../src/projects/records/maskPlanRecord';
import type { ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';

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
/** A bake input: the set touched every texel with label 0, nothing hidden. */
const bakeInput = (plan: MaskPlan, setId: string) => ({ setLabels: new Uint8Array(SIZE * SIZE), hiddenTexels: null, startMaps: START, size: SIZE, plan, setId });

function ports(overrides: Partial<MasksControllerPorts> = {}) {
  let ids = 0;
  const bakes: { resolve(maps: BakedMaps): void }[] = [];
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    readBlob: vi.fn(async () => new Blob(['labels'])),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_p: string, _b: Blob, input: { channel: string }) => ({ ok: true as const, value: { id: `pic-${input.channel}` } })),
    rewriteGeneratedPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  const bake = vi.fn(({ record }: { record: { rows: MaskRow[] } }) => new Promise<BakedMaps>((resolve) => void bakes.push({ resolve: () => resolve({ rough: grey(record.rows[0]!.rough * 255), metal: grey(record.rows[0]!.metal * 255) }) })));
  const base: MasksControllerPorts = {
    store: store as never,
    projectId: 'p',
    materials: () => [{ materialIndex: 0, materialName: 'M0' }],
    newId: () => `id-${++ids}`,
    now: () => 7,
    loadTable: async () => TABLE,
    matchNow: async () => null,
    bake: bake as never,
    encodeGrey: async () => new Blob(['png']),
    decodeLabels: async () => new Uint8Array(SIZE * SIZE),
    loadGrey: async () => grey(100),
  };
  return { store, bake, bakes, ports: { ...base, ...overrides } as MasksControllerPorts };
}

async function withMasks(overrides: Partial<MasksControllerPorts> = {}) {
  const h = ports(overrides);
  const controller = createMasksController(h.ports);
  const replaced = controller.bake(bakeInput(PLAN, 'set-1'));
  await vi.advanceTimersByTimeAsync(0);
  h.bakes.shift()!.resolve(undefined as never);
  expect(await replaced).toEqual({ ok: true, value: undefined });
  return { ...h, controller };
}

const flushBakes = async (h: { bakes: { resolve(maps: BakedMaps): void }[] }, count = 1): Promise<void> => {
  for (let index = 0; index < count; index += 1) {
    await vi.advanceTimersByTimeAsync(0);
    h.bakes.shift()?.resolve(undefined as never);
  }
  await vi.advanceTimersByTimeAsync(0);
};

describe('MasksController.replace (mask-mode R12-R15)', () => {
  it('mask-mode R13 makes the record from the plan, writes the labels, the two pictures and the record, and holds it as the current masks', async () => {
    const { controller, store } = await withMasks();
    const state = controller.state()!;
    expect(state.record).toMatchObject({ setId: 'set-1', albedoPictureId: 'albedo-1', size: SIZE, roughPictureId: 'pic-rough', metalPictureId: 'pic-metal', createdAt: 7 });
    expect(state.record.labelsBlobKey).toMatch(/^masks\/.+\.png$/);
    expect(state.record.core.rows.map((row) => [row.name, row.material, row.rough, row.metal])).toEqual([['Body', 'Steel', 0.3, 1], ['Handle', 'Wood', 0.7, 0]]);
    expect(state.record.core.feather).toBe(1);
    expect(store.saveMasks).toHaveBeenCalledTimes(1);
    expect(store.applyPicture).toHaveBeenCalledTimes(2);
  });

  it('mask-mode R12 matching that was not finished at Bake is computed now', async () => {
    const matchNow = vi.fn(async () => [{ material: 'Wood', top3: [], kind: 'keyword' as const }, { material: 'Steel', top3: [], kind: 'keyword' as const }]);
    const h = ports({ matchNow });
    const controller = createMasksController(h.ports);
    const withoutMatches: MaskPlan = { ...PLAN };
    delete withoutMatches.matches;
    const replaced = controller.bake(bakeInput(withoutMatches, 'set-1'));
    await flushBakes(h);
    await replaced;
    expect(matchNow).toHaveBeenCalledTimes(1);
    expect(controller.state()!.record.core.rows.map((row) => row.material)).toEqual(['Wood', 'Steel']);
  });

  it('mask-mode R13 a record that cannot be stored is an error and the earlier masks stay', async () => {
    const { controller, store, bakes } = await withMasks();
    const before = controller.state()!.record;
    store.saveMasks.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } } as never);
    const replaced = controller.bake(bakeInput(PLAN, 'set-2'));
    await flushBakes({ bakes });
    const result = await replaced;
    expect(result.ok).toBe(false);
    expect(controller.state()!.record).toBe(before);
  });
});

describe('MasksController edits (mask-mode R14, R18)', () => {
  it('mask-mode R14 an edit shows at once in memory and writes no file and no record until the idle pause', async () => {
    const h = await withMasks();
    h.store.saveMasks.mockClear();
    const seen: unknown[] = [];
    h.controller.onMaps((maps) => seen.push(maps));
    h.controller.editRows([0], { rough: 0.9 });
    await flushBakes(h);
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.9);
    expect(seen).toHaveLength(1);
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled();
    expect(h.store.saveMasks).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2100);
    expect(h.store.rewriteGeneratedPicture).not.toHaveBeenCalled(); // the pictures exist only as recorded ids here: the project has none, so they are recreated
    expect(h.store.saveGeneratedPicture).toHaveBeenCalled();
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R14 an edit answers true once its bake has finished, and not before, so a slider keeps its new value until then', async () => {
    const h = await withMasks();
    let answer: boolean | undefined;
    void h.controller.editRows([0], { rough: 0.9 }).then((stored) => (answer = stored));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).toBeUndefined();
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.3); // still the old value while the bake runs
    await flushBakes(h);
    expect(answer).toBe(true);
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.9);
  });

  it('mask-mode R14 an edit whose bake fails answers false, so the slider can go back to the stored value', async () => {
    const h = await withMasks();
    h.bake.mockRejectedValueOnce(new Error('worker failed'));
    const answer = h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    expect(await answer).toBe(false);
    expect(h.controller.state()!.record.core.rows[0]!.rough).toBe(0.3);
  });

  it('mask-mode R14 the feather and Reset all answer after their bake too', async () => {
    const h = await withMasks();
    let feather: boolean | undefined;
    void h.controller.setFeather(3).then((stored) => (feather = stored));
    await flushBakes(h);
    expect(feather).toBe(true);
    let reset: boolean | undefined;
    void h.controller.resetAll().then((stored) => (reset = stored));
    await flushBakes(h);
    expect(reset).toBe(true);
  });

  it('mask-mode R14 several edits in a row make one write after the last one', async () => {
    const h = await withMasks();
    h.store.saveMasks.mockClear();
    h.controller.editRows([0], { rough: 0.1 });
    await flushBakes(h);
    await vi.advanceTimersByTimeAsync(1000);
    h.controller.editRows([1], { metal: 0.5 });
    await flushBakes(h);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.store.saveMasks).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1200);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R14 edits that arrive while a bake runs are merged into one further bake, one bake at a time', async () => {
    const h = await withMasks();
    h.bake.mockClear();
    h.controller.editRows([0], { rough: 0.1 });
    h.controller.editRows([0], { metal: 0.2 });
    h.controller.editRows([1], { rough: 0.3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.bake).toHaveBeenCalledTimes(1);
    await flushBakes(h, 2);
    expect(h.bake).toHaveBeenCalledTimes(2);
    const rows = h.controller.state()!.record.core.rows;
    expect([rows[0]!.rough, rows[0]!.metal, rows[1]!.rough]).toEqual([0.1, 0.2, 0.3]);
  });

  it('mask-mode R18 one edit applies to every selected component in one bake', async () => {
    const h = await withMasks();
    h.bake.mockClear();
    h.controller.editRows([0, 1], { rough: 0.55 });
    await flushBakes(h);
    expect(h.bake).toHaveBeenCalledTimes(1);
    expect(h.controller.state()!.record.core.rows.map((row) => row.rough)).toEqual([0.55, 0.55]);
  });

  it('mask-mode R18 a base material change takes that material\'s roughness and metal', async () => {
    const h = await withMasks();
    h.controller.editRows([0], { material: 'Wood' });
    await flushBakes(h);
    expect(h.controller.state()!.record.core.rows[0]).toMatchObject({ material: 'Wood', rough: 0.7, metal: 0 });
  });

  it('mask-mode R18 the feather changes and re-bakes; Reset all puts every row back to its matched material', async () => {
    const h = await withMasks();
    h.controller.setFeather(3);
    await flushBakes(h);
    expect(h.controller.state()!.record.core.feather).toBe(3);
    h.controller.editRows([0], { rough: 0.9 });
    await flushBakes(h);
    h.controller.resetAll();
    await flushBakes(h);
    expect(h.controller.state()!.record.core.rows[0]).toMatchObject({ material: 'Steel', rough: 0.3, metal: 1 });
  });

  it('mask-mode R14 a bake that fails changes nothing and says so', async () => {
    const h = await withMasks();
    const before = h.controller.state()!.record.core;
    h.bake.mockRejectedValueOnce(new Error('worker died'));
    h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.controller.state()!.record.core).toBe(before);
    expect(h.controller.state()!.message).toBe('The masks could not be saved.');
  });

  it('mask-mode R14 the colour mixin is refused while the source albedo is not available, and bakes with the albedo\'s grey when it is', async () => {
    const h = await withMasks();
    h.controller.setAlbedo({ inForce: 'albedo-1', sourceAvailable: false });
    h.bake.mockClear();
    h.controller.editRows([0], { mix: { on: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.bake).not.toHaveBeenCalled();
    h.controller.setAlbedo({ inForce: 'albedo-1', sourceAvailable: true });
    h.controller.editRows([0], { mix: { on: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.bake).toHaveBeenCalledWith(expect.objectContaining({ grey: expect.objectContaining({ channels: 1 }) }));
  });
});

describe('MasksController saving (mask-mode R14)', () => {
  it('mask-mode R14 a flush point writes the pending edit at once and a second flush writes nothing', async () => {
    const h = await withMasks();
    h.store.saveMasks.mockClear();
    h.controller.editRows([0], { rough: 0.9 });
    await flushBakes(h);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R14 a save that fails says "The masks could not be saved." and the next flush retries', async () => {
    const h = await withMasks();
    h.controller.editRows([0], { rough: 0.9 });
    await flushBakes(h);
    h.store.saveMasks.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } } as never);
    expect(await h.controller.flush()).toBe(false);
    expect(h.controller.state()!.message).toBe('The masks could not be saved.');
    expect(await h.controller.flush()).toBe(true);
    expect(h.controller.state()!.message).toBeNull();
  });

  it('mask-mode R14 a bake that finishes after the controller was closed writes nothing and shows nothing', async () => {
    const h = await withMasks();
    h.store.saveMasks.mockClear();
    const seen = vi.fn();
    h.controller.onMaps(seen);
    h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    h.controller.dispose();
    await flushBakes(h);
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).not.toHaveBeenCalled();
    expect(h.store.saveMasks).not.toHaveBeenCalled();
  });
});

describe('MasksController state (mask-mode R19, R22)', () => {
  it('mask-mode R19 the masks are stale exactly while the albedo in force is not the source albedo', async () => {
    const h = await withMasks();
    h.controller.setAlbedo({ inForce: 'albedo-1', sourceAvailable: true });
    expect(h.controller.state()!.stale).toBe(false);
    h.controller.setAlbedo({ inForce: 'albedo-9', sourceAvailable: true });
    expect(h.controller.state()!.stale).toBe(true);
    h.controller.setAlbedo({ inForce: null, sourceAvailable: true });
    expect(h.controller.state()!.stale).toBe(true);
  });

  it('mask-mode R22 load reads the labels file of the project\'s record', async () => {
    const h = ports();
    const controller = createMasksController(h.ports);
    const record: ProjectMasksRecord = { setId: 's', albedoPictureId: 'albedo-1', size: SIZE, labelsBlobKey: 'masks/x.png', roughPictureId: 'r', metalPictureId: 'm', createdAt: 1, componentIds: [], core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [] } };
    await controller.load(record);
    expect(h.store.readBlob).toHaveBeenCalledWith('p', 'masks/x.png');
    expect(controller.state()?.record).toBe(record);
  });

  it('mask-mode R22 a labels file that cannot be read means no masks and the message "The material masks could not be read."', async () => {
    const h = ports({ decodeLabels: async () => null });
    const controller = createMasksController(h.ports);
    await controller.load({ setId: 's', albedoPictureId: 'a', size: SIZE, labelsBlobKey: 'masks/x.png', roughPictureId: null, metalPictureId: null, createdAt: 1, componentIds: [], core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [] } });
    expect(controller.state()).toBeNull();
    expect(controller.message()).toBe('The material masks could not be read.');
  });

  it('mask-mode R17 subscribers are told of every change and stop being told after they unsubscribe', async () => {
    const h = await withMasks();
    const listener = vi.fn();
    const unsubscribe = h.controller.subscribe(listener);
    h.controller.setAlbedo({ inForce: 'x', sourceAvailable: true });
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    unsubscribe();
    h.controller.setAlbedo({ inForce: 'y', sourceAvailable: true });
    expect(listener).not.toHaveBeenCalled();
  });
});

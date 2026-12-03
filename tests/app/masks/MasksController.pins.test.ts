import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BakedMaps, type PixelImage } from '../../../src/materialMasks';
import type { BakeSessionHandle } from '../../../src/app/masks/MaskBakeSessionClient';
import { createMasksController, type MasksControllerPorts } from '../../../src/app/masks/MasksController';
import type { PictureTarget } from '../../../src/projects/ProjectStore';
import type { MaskPlan } from '../../../src/projects/records/maskPlanRecord';
import type { ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const TABLE = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]], Wood: [0.7, 0, [120, 80, 40]] });
const SIZE = 4;
const NOT_SAVED = 'The masks could not be saved.';
const NOT_APPLIED = 'The masks were saved but could not be applied. Apply them from the Materials tab.';
const REFUSED = { ok: false as const, error: { code: 'quota-exceeded' as const, message: 'full' } };
const PLAN: MaskPlan = {
  albedoPictureId: 'albedo-1', describeModelId: 'm', userPrompt: '',
  components: [{ id: 'c-body', name: 'Body', description: 'steel body', location: 'centre' }, { id: 'c-handle', name: 'Handle', description: 'wood', location: 'top' }],
  palette: paletteFor(2),
  matches: [{ material: 'Steel', top3: [], kind: 'embedding' }, { material: 'Wood', top3: [], kind: 'embedding' }],
};
const grey = (value: number, size = SIZE): PixelImage => ({ width: size, height: size, channels: 1, data: new Uint8Array(size * size).fill(value) });
const bakeInput = (size = SIZE, plan: MaskPlan = PLAN, setId = 'set-1') => ({ setLabels: new Uint8Array(size * size), hiddenTexels: null, startMaps: { rough: grey(255, size), metal: grey(0, size) }, size, plan, setId });
const STORED: ProjectMasksRecord = {
  setId: 'stored', albedoPictureId: 'albedo-1', size: SIZE, labelsBlobKey: 'masks/stored.png', roughPictureId: 'pic-rough', metalPictureId: 'pic-metal', createdAt: 1, componentIds: ['c-lid'],
  core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [{ label: 0, name: 'Lid', material: 'Wood', rough: 0.7, metal: 0, mix: { on: false, rough: 0, metal: 0, invert: false } }] as never },
};

/** A promise a test settles by hand. */
function held<T>() {
  let release: (value: T) => void = () => undefined;
  let refuse: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    release = resolve;
    refuse = reject;
  });
  return { promise, release, refuse };
}

type Written = { ok: true; value: undefined } | typeof REFUSED;

function harness(overrides: Partial<MasksControllerPorts> = {}) {
  let ids = 0;
  const log: string[] = [];
  const pictures: Array<{ id: string }> = [];
  const store = {
    saveMasks: vi.fn<() => Promise<Written>>(async () => {
      log.push('saveMasks');
      return { ok: true, value: undefined };
    }),
    readBlob: vi.fn(async () => new Blob(['labels'])),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [...pictures], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_p: string, _b: Blob, input: { channel: string }) => {
      const id = `pic-${input.channel}`;
      pictures.push({ id });
      log.push(`picture ${id}`);
      return { ok: true as const, value: { id } };
    }),
    rewriteGeneratedPicture: vi.fn<(project: string, id: string) => Promise<Written>>(async (_project, id) => {
      log.push(`picture ${id}`);
      return { ok: true, value: undefined };
    }),
    applyPicture: vi.fn<(project: string, id: string, targets: readonly PictureTarget[]) => Promise<Written>>(async () => ({ ok: true, value: undefined })),
  };
  const bake = vi.fn(async () => ({ rough: grey(10), metal: grey(20) }));
  const bakeMaps = vi.fn(async ({ maps }: { maps: Array<'rough' | 'metal'> }) => Object.fromEntries(maps.map((which) => [which, grey(which === 'rough' ? 111 : 222)])) as Partial<BakedMaps>);
  const ports: MasksControllerPorts = {
    store: store as never, projectId: 'p', materials: () => [{ materialIndex: 0, materialName: 'M0' }], newId: () => `id-${++ids}`, now: () => 7, loadTable: async () => TABLE, matchNow: async () => null,
    bake: bake as never, bakeMaps: bakeMaps as never, encodeGrey: async () => new Blob(['png']), decodeLabels: async () => new Uint8Array(SIZE * SIZE), loadGrey: async () => grey(100), ...overrides,
  };
  const controller = createMasksController(ports);
  const shown = vi.fn();
  controller.onMaps(shown);
  return { controller, ports, store, bake, bakeMaps, pictures, log, shown };
}

async function withMasks(overrides: Partial<MasksControllerPorts> = {}) {
  const h = harness(overrides);
  expect(await h.controller.bake(bakeInput())).toEqual({ ok: true, value: undefined });
  for (const spy of [h.store.saveMasks, h.store.saveGeneratedPicture, h.store.rewriteGeneratedPicture, h.shown]) spy.mockClear();
  h.log.length = 0;
  return h;
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const settled = async <T>(answer: Promise<T>): Promise<T> => {
  await tick();
  return answer;
};

describe('MasksController Bake (mask-mode R11, R14)', () => {
  it('mask-mode R11 a set baked at 1024 into a record of 2048 makes it 1024, and the record is written once, after both pictures', async () => {
    const h = harness();
    expect(await h.controller.bake(bakeInput(2048))).toEqual({ ok: true, value: undefined });
    h.store.saveMasks.mockClear();
    h.log.length = 0;
    expect(await h.controller.bake(bakeInput(1024, PLAN, 'set-2'))).toEqual({ ok: true, value: undefined });
    expect(h.controller.state()!.record.size).toBe(1024);
    expect(h.controller.state()!.labels).toHaveLength(1024 * 1024);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
    expect(h.log).toEqual(['picture pic-rough', 'picture pic-metal', 'saveMasks']);
  });

  it('mask-mode R11 a record the store refuses answers not ok, keeps the published state and shows no maps', async () => {
    const h = await withMasks();
    const before = h.controller.state();
    const listener = vi.fn();
    h.controller.subscribe(listener);
    h.store.saveMasks.mockResolvedValueOnce(REFUSED);
    expect(await h.controller.bake(bakeInput(SIZE, PLAN, 'set-2'))).toEqual({ ok: false, error: NOT_SAVED });
    expect(h.controller.state()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(h.shown).not.toHaveBeenCalled();
  });

  it('mask-mode R14 pictures that are saved but cannot be applied answer ok with the not-applied notice, and the masks are adopted', async () => {
    const h = harness();
    h.store.applyPicture.mockResolvedValue(REFUSED);
    expect(await h.controller.bake(bakeInput())).toEqual({ ok: true, value: undefined, notice: NOT_APPLIED });
    expect(h.controller.state()!.record.setId).toBe('set-1');
    expect(h.shown).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R11 a bake job that fails answers "Could not bake the masks. Nothing changed." and writes nothing', async () => {
    const h = await withMasks();
    h.bake.mockRejectedValueOnce(new Error('worker died'));
    expect(await h.controller.bake(bakeInput(SIZE, PLAN, 'set-2'))).toEqual({ ok: false, error: 'Could not bake the masks. Nothing changed.' });
    expect(h.log).toEqual([]);
  });

  it('mask-mode R11 a material list that cannot be loaded answers its error and bakes nothing', async () => {
    const h = harness({ loadTable: async () => Promise.reject(new Error('offline')) });
    expect(await h.controller.bake(bakeInput())).toEqual({ ok: false, error: 'The material list could not be loaded.' });
    expect(h.bake).not.toHaveBeenCalled();
  });

  it('mask-mode R11 a controller closed before the Bake answers not saved and bakes nothing', async () => {
    const h = await withMasks();
    h.bake.mockClear();
    h.controller.dispose();
    expect(await h.controller.bake(bakeInput())).toEqual({ ok: false, error: NOT_SAVED });
    expect(h.bake).not.toHaveBeenCalled();
  });

  it('mask-mode R11 a matching, a grey read or a picture encode that throws makes the Bake itself reject', async () => {
    const unmatched: MaskPlan = { ...PLAN };
    delete unmatched.matches;
    const matching = harness({ matchNow: async () => Promise.reject(new Error('no match')) });
    await expect(matching.controller.bake(bakeInput(SIZE, unmatched))).rejects.toThrow('no match');

    const greyRead = harness({ loadGrey: async () => Promise.reject(new Error('no grey')) });
    await greyRead.controller.load({ ...STORED, core: { ...STORED.core, rows: STORED.core.rows.map((row) => ({ ...row, mix: { on: true, rough: 0, metal: 0, invert: false } })) } });
    await expect(greyRead.controller.bake(bakeInput())).rejects.toThrow('no grey');

    const encode = harness({ encodeGrey: async () => Promise.reject(new Error('no encode')) });
    await expect(encode.controller.bake(bakeInput())).rejects.toThrow('no encode');
  });

  it('mask-mode R11 the record the Bake merges into is the one held after the pending save and the material list', async () => {
    const table = held<typeof TABLE>();
    const h = harness({ loadTable: () => table.promise });
    const answer = h.controller.bake(bakeInput());
    await tick();
    await h.controller.load(STORED);
    table.release(TABLE);
    expect(await answer).toEqual({ ok: true, value: undefined });
    expect(h.controller.state()!.record.componentIds).toEqual(['c-lid', 'c-body', 'c-handle']);

    const flushed = await withMasks();
    await settled(flushed.controller.editRows([0], { rough: 0.9 }));
    const write = held<Written>();
    flushed.store.rewriteGeneratedPicture.mockImplementationOnce(() => write.promise);
    void flushed.controller.flush();
    await tick();
    const second = flushed.controller.bake(bakeInput(SIZE, PLAN, 'set-2'));
    await flushed.controller.load(STORED);
    write.release({ ok: true, value: undefined });
    expect(await second).toEqual({ ok: true, value: undefined });
    expect(flushed.controller.state()!.record.componentIds).toEqual(['c-lid', 'c-body', 'c-handle']);
  });

  it('mask-mode R28 a Bake asks for the island coverage twice at the bake\'s size, once for the bake and once for what the maps were baked with', async () => {
    const islandCoverage = vi.fn(() => null);
    const h = harness({ islandCoverage });
    expect(await h.controller.bake(bakeInput())).toEqual({ ok: true, value: undefined });
    expect(islandCoverage.mock.calls).toEqual([[SIZE], [SIZE]]);
  });

  it('mask-mode R11 a close while the Bake writes its record answers ok and shows nothing', async () => {
    const islandCoverage = vi.fn(() => null);
    const h = await withMasks({ islandCoverage });
    islandCoverage.mockClear();
    const write = held<Written>();
    h.store.saveMasks.mockImplementationOnce(() => write.promise);
    const answer = h.controller.bake(bakeInput(SIZE, PLAN, 'set-2'));
    await tick();
    h.controller.dispose();
    write.release({ ok: true, value: undefined });
    expect(await answer).toEqual({ ok: true, value: undefined });
    expect(h.shown).not.toHaveBeenCalled();
    expect(h.controller.state()!.record.setId).toBe('set-1');
    expect(islandCoverage).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R11 a load during a Bake is overtaken by the Bake (known bug B3: the Bake takes no generation check)', async () => {
    const write = held<Written>();
    const h = harness();
    h.store.saveMasks.mockImplementationOnce(() => write.promise);
    const answer = h.controller.bake(bakeInput());
    await tick();
    await h.controller.load(undefined);
    write.release({ ok: true, value: undefined });
    expect(await answer).toEqual({ ok: true, value: undefined });
    expect(h.controller.state()!.record.setId).toBe('set-1');
  });
});

describe('MasksController saving (mask-bake-session R11)', () => {
  it('mask-bake-session R11 a record write refused at idle sets the message, and the next flush rewrites the same maps and answers true', async () => {
    const h = await withMasks();
    h.store.saveMasks.mockResolvedValueOnce(REFUSED);
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    await tick(2100);
    expect(h.controller.state()!.message).toBe(NOT_SAVED);
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.rewriteGeneratedPicture.mock.calls.map((call) => call[1])).toEqual(['pic-rough', 'pic-rough']);
    expect(h.store.saveMasks).toHaveBeenCalledTimes(2);
    expect(h.controller.state()!.message).toBeNull();
  });

  it('mask-bake-session R11 a load or a close while a picture write is held writes no record for the old one and the save answers true', async () => {
    for (const end of ['load', 'dispose'] as const) {
      const h = await withMasks();
      await settled(h.controller.editRows([0], { rough: 0.9 }));
      const write = held<Written>();
      h.store.rewriteGeneratedPicture.mockImplementationOnce(() => write.promise);
      const flushed = h.controller.flush();
      await tick();
      if (end === 'load') await h.controller.load(STORED);
      else h.controller.dispose();
      write.release({ ok: true, value: undefined });
      expect(await flushed, end).toBe(true);
      expect(h.store.saveMasks, end).not.toHaveBeenCalled();
    }
  });

  it('mask-bake-session R11 a write that fails after a load answers false, sets no message and owes the new record nothing', async () => {
    for (const failing of ['picture', 'record'] as const) {
      const h = await withMasks({ loadOwnedMaps: async () => ({ rough: grey(1), metal: grey(2) }) });
      await settled(h.controller.editRows([1], { metal: 0.5 }));
      const write = held<Written>();
      if (failing === 'picture') h.store.rewriteGeneratedPicture.mockImplementationOnce(() => write.promise);
      else h.store.saveMasks.mockImplementationOnce(() => write.promise);
      const flushed = h.controller.flush();
      await tick();
      await h.controller.load(STORED);
      write.release(REFUSED);
      expect(await flushed, failing).toBe(false);
      expect(h.controller.state()!.message, failing).toBeNull();
      h.store.rewriteGeneratedPicture.mockClear();
      await settled(h.controller.editRows([0], { rough: 0.2 }));
      expect(await h.controller.flush(), failing).toBe(true);
      expect(h.store.rewriteGeneratedPicture.mock.calls.map((call) => call[1]), failing).toEqual(['pic-rough']);
    }
  });

  it('mask-bake-session R11 a record write that finishes after a load leaves the new record as it is', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    const write = held<Written>();
    h.store.saveMasks.mockImplementationOnce(() => write.promise);
    const flushed = h.controller.flush();
    await tick();
    const next = { ...STORED, roughPictureId: 'other-rough', metalPictureId: 'other-metal' };
    await h.controller.load(next);
    write.release({ ok: true, value: undefined });
    expect(await flushed).toBe(true);
    expect(h.controller.state()!.record).toBe(next);
  });

  it('mask-bake-session R11 the materials a recreated picture is applied to are those of the model shown at the write', async () => {
    let materials: PictureTarget[] = [{ materialIndex: 0, materialName: 'M0' }];
    const h = await withMasks({ materials: () => materials });
    h.pictures.length = 0;
    h.store.applyPicture.mockClear();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    materials = [{ materialIndex: 3, materialName: 'M3' }];
    expect(await h.controller.flush()).toBe(true);
    expect(h.store.applyPicture.mock.calls.map((call) => call[2])).toEqual([materials, materials]);
  });
});

/** A session whose edit waits for the test. */
function heldSession() {
  const reply = held<never>();
  const end = vi.fn();
  const handle: BakeSessionHandle = { setGrey: () => undefined, edit: () => reply.promise, alive: () => true, end };
  return { reply, end, start: vi.fn(() => handle) };
}

describe('MasksController bake session at the end of a record (mask-bake-session R5, R12)', () => {
  it('mask-bake-session R12 a session edit that fails after a close or a load never runs the one-shot job', async () => {
    for (const closing of ['dispose', 'load'] as const) {
      const session = heldSession();
      const h = await withMasks({ startBakeSession: session.start });
      h.bake.mockClear();
      const answer = h.controller.editRows([0], { rough: 0.9 });
      await tick();
      expect(session.start, closing).toHaveBeenCalledTimes(1);
      if (closing === 'dispose') h.controller.dispose();
      else await h.controller.load(undefined);
      session.reply.refuse(new Error('session died'));
      expect(await settled(answer), closing).toBe(false);
      expect(h.bake, closing).not.toHaveBeenCalled();
      expect(h.bakeMaps, closing).not.toHaveBeenCalled();
    }
  });

  it('mask-bake-session R5 a load ends the session before it reads the labels', async () => {
    const session = heldSession();
    const h = await withMasks({ startBakeSession: session.start });
    void h.controller.editRows([0], { rough: 0.9 });
    await tick();
    h.store.readBlob.mockImplementationOnce(() => new Promise<Blob>(() => undefined));
    void h.controller.load(STORED);
    expect(session.end).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R5 a close ends the session while the listeners are still attached, then disposes the ports', async () => {
    const order: string[] = [];
    const session = heldSession();
    const h = await withMasks({ startBakeSession: session.start, dispose: () => void order.push('ports') });
    void h.controller.editRows([0], { rough: 0.9 });
    await tick();
    h.controller.subscribe(() => void order.push('listener'));
    session.end.mockImplementation(() => {
      order.push('session');
      h.controller.setAlbedo({ inForce: 'x', sourceAvailable: true });
    });
    h.controller.dispose();
    expect(order).toEqual(['session', 'listener', 'ports']);
  });
});

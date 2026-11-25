import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BakedMaps, type PixelImage } from '../../../src/materialMasks';
import type { BakeSessionHandle, SessionEditInput, SessionStartInput } from '../../../src/app/masks/MaskBakeSessionClient';
import type { MapResult } from '../../../src/materialMasks/bake/mapResult';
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

/** A session port whose sessions answer each edit with a map of one value per name; `fail` makes the next edit reject. */
function makeSessions() {
  const started: Array<{ input: SessionStartInput; edits: SessionEditInput[]; greys: Array<PixelImage | null>; ended: boolean; alive: boolean; fail: boolean }> = [];
  const startBakeSession = vi.fn((input: SessionStartInput): BakeSessionHandle => {
    const entry = { input, edits: [] as SessionEditInput[], greys: [] as Array<PixelImage | null>, ended: false, alive: true, fail: false };
    started.push(entry);
    return {
      setGrey: (next) => void entry.greys.push(next),
      edit: async (edit) => {
        entry.edits.push(edit);
        if (entry.fail) {
          entry.alive = false;
          throw new Error('session died');
        }
        return Object.fromEntries(edit.maps.map((which) => [which, { kind: 'whole', bytes: grey(which === 'rough' ? 77 : 88).data }])) as Partial<Record<'rough' | 'metal', MapResult>>;
      },
      alive: () => entry.alive,
      end: () => {
        entry.ended = true;
        entry.alive = false;
      },
    };
  });
  return { started, startBakeSession };
}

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
  const bakeMaps = vi.fn(async ({ maps }: { maps: Array<'rough' | 'metal'> }) => Object.fromEntries(maps.map((which) => [which, grey(which === 'rough' ? 111 : 222)])) as Partial<BakedMaps>);
  const coverage = new Uint8Array(SIZE * SIZE).fill(1);
  const sessions = makeSessions();
  const ports: MasksControllerPorts = {
    store: store as never, projectId: 'p', materials: () => [{ materialIndex: 0, materialName: 'M0' }], newId: () => `id-${++ids}`, now: () => 7, loadTable: async () => TABLE, matchNow: async () => null,
    bake: bake as never, bakeMaps: bakeMaps as never, islandCoverage: () => coverage, startBakeSession: sessions.startBakeSession,
    encodeGrey: async () => new Blob(['png']), decodeLabels: async () => new Uint8Array(SIZE * SIZE), loadGrey: async () => grey(100), ...overrides,
  };
  return { ports, store, bake, bakeMaps, coverage, ...sessions };
}

async function withMasks(overrides: Partial<MasksControllerPorts> = {}) {
  const h = makePorts(overrides);
  const controller = createMasksController(h.ports);
  expect(await controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
  return { ...h, controller };
}

async function settled(answer: Promise<boolean>): Promise<boolean> {
  await vi.advanceTimersByTimeAsync(0);
  return answer;
}

describe('MasksController bake session lifecycle (mask-bake-session R5)', () => {
  it('mask-bake-session R5 no session exists after a load or a Bake, only after the first edit', async () => {
    const h = await withMasks();
    expect(h.startBakeSession).not.toHaveBeenCalled();
    expect(await settled(h.controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.startBakeSession).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R5 one session serves every edit of a record, and it starts with the maps, the labels and the coverage in memory', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    await settled(h.controller.editRows([1], { metal: 0.5 }));
    expect(h.startBakeSession).toHaveBeenCalledTimes(1);
    expect(h.started[0]!.edits).toHaveLength(2);
    expect(h.started[0]!.input.coverage).toBe(h.coverage);
    expect(h.started[0]!.input.size).toBe(SIZE);
    expect(h.started[0]!.input.maps.rough.data[0]).toBe(10); // the Bake's maps, which the session starts from
    expect(h.bakeMaps).not.toHaveBeenCalled();
    expect(h.bake).toHaveBeenCalledTimes(1); // the Bake only
  });

  it('mask-bake-session R5 a Bake ends the session, and the next edit starts a new one from the new maps', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    expect(await h.controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
    expect(h.started[0]!.ended).toBe(true);
    await settled(h.controller.editRows([0], { rough: 0.2 }));
    expect(h.startBakeSession).toHaveBeenCalledTimes(2);
    expect(h.started[1]!.input.maps.rough.data[0]).toBe(10);
  });

  it('mask-bake-session R5 a load of another record, a load of none and a dispose each end the session', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    await h.controller.load(undefined);
    expect(h.started[0]!.ended).toBe(true);

    const second = await withMasks();
    await settled(second.controller.editRows([0], { rough: 0.9 }));
    second.controller.dispose();
    expect(second.started[0]!.ended).toBe(true);
  });

  it('mask-bake-session R5 the grey goes to the session when a row has the Colour mixin on, and only when it changes', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { mix: { on: true, rough: 0.5, metal: 0, invert: false } }));
    expect(h.started[0]!.input.grey).toBeDefined();
    await settled(h.controller.editRows([0], { mix: { on: true, rough: 0.7, metal: 0, invert: false } }));
    expect(h.started[0]!.greys).toEqual([]); // the same grey object, nothing re-sent
  });

  it('mask-bake-session R5 with no start maps there is no session and the edit runs as the one-shot job with no base', async () => {
    const h = makePorts();
    const controller = createMasksController(h.ports);
    await controller.load({ setId: 's', albedoPictureId: 'albedo-1', size: SIZE, labelsBlobKey: 'k', roughPictureId: null, metalPictureId: null, componentIds: ['c-body'], core: { rows: [{ label: 0, material: 'Steel', rough: 0.3, metal: 1 }] as never, feather: 1 }, createdAt: 1 } as never);
    expect(await settled(controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.startBakeSession).not.toHaveBeenCalled();
    expect(h.bake).toHaveBeenCalledTimes(1);
    expect((h.bake.mock.calls[0] as unknown as [{ base?: unknown }])[0].base).toBeUndefined();
  });
});

describe('MasksController bake session ends with its record (mask-bake-session R5)', () => {
  const stored = { setId: 's', albedoPictureId: 'albedo-1', size: SIZE, labelsBlobKey: 'k', roughPictureId: 'r', metalPictureId: 'm', componentIds: ['c-body'], core: { rows: [{ label: 0, material: 'Steel', rough: 0.3, metal: 1 }] as never, feather: 1 }, createdAt: 1 } as never;

  it('mask-bake-session R5 a close while the first edit reads the pictures starts no session', async () => {
    let release: (maps: BakedMaps) => void = () => undefined;
    const h = makePorts({ loadOwnedMaps: () => new Promise<BakedMaps>((resolve) => (release = resolve)) });
    const controller = createMasksController(h.ports);
    await controller.load(stored);
    const answer = controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    controller.dispose();
    release(START);
    expect(await answer).toBe(false);
    expect(h.startBakeSession).not.toHaveBeenCalled();
  });
});

describe('MasksController widens an edit when the grey or the coverage moved (mask-bake-session R4)', () => {
  it('mask-bake-session R4 R1 a grey that is gone since the maps were baked makes the next edit bake both maps at every label', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { mix: { on: true, rough: 0.5, metal: 0.5, invert: false } }));
    await settled(h.controller.editRows([1], { rough: 0.9 }));
    expect(h.started[0]!.edits.at(-1)!.maps).toEqual(['rough']); // the grey did not move
    h.controller.setAlbedo({ inForce: 'albedo-1', sourceAvailable: false });
    await settled(h.controller.editRows([1], { rough: 0.5 }));
    expect(h.started[0]!.edits.at(-1)!.maps).toEqual(['rough', 'metal']);
    expect(h.started[0]!.edits.at(-1)!.changedLabels).toBe('all');
  });

  it('mask-bake-session R4 R1 a coverage that is another object since the maps were baked makes the next edit bake both maps at every label', async () => {
    let coverage: Uint8Array | null = new Uint8Array(SIZE * SIZE).fill(1);
    const h = await withMasks({ islandCoverage: () => coverage });
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    expect(h.started[0]!.edits[0]!.maps).toEqual(['rough']);
    coverage = null;
    await settled(h.controller.editRows([0], { rough: 0.5 }));
    expect(h.started.at(-1)!.edits.at(-1)!.maps).toEqual(['rough', 'metal']);
  });

  it('mask-bake-session R4 an edit that changes nothing the bake reads, with the same grey and coverage, still bakes nothing', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    const edits = h.started[0]!.edits.length;
    expect(await settled(h.controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.started[0]!.edits).toHaveLength(edits);
  });
});

describe('MasksController bake session messages (mask-bake-session R6)', () => {
  it('mask-bake-session R6 an edit sends the rows, the feather, the changed maps and the changed labels, and shows only those maps', async () => {
    const h = await withMasks();
    const shown: Array<readonly string[]> = [];
    h.controller.onMaps((_maps, changed) => shown.push(changed));
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    const edit = h.started[0]!.edits[0]!;
    expect(edit.maps).toEqual(['rough']);
    expect(edit.changedLabels).toEqual([0]);
    expect(edit.feather).toBe(h.controller.state()!.record.core.feather);
    expect(edit.rows.length).toBe(h.controller.state()!.record.core.rows.length);
    expect(shown).toEqual([['rough']]);
  });

  it('mask-bake-session R6 the maps the page holds are the reply\'s for the changed map and the earlier object for the other', async () => {
    const h = await withMasks();
    const seen: BakedMaps[] = [];
    h.controller.onMaps((maps) => seen.push(maps as BakedMaps));
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    expect(seen[0]!.rough.data[0]).toBe(77);
    expect(seen[0]!.metal).toBe(h.started[0]!.input.maps.metal); // the very object the page held
  });

  it('mask-bake-session R6 a rectangles reply is laid over a copy of the earlier map, the earlier map is untouched, and the listener gets the rectangles', async () => {
    const h = await withMasks();
    let earlier: Uint8Array | null = null;
    h.startBakeSession.mockImplementationOnce((input) => {
      earlier = input.maps.rough.data;
      const handle = makeSessions().startBakeSession(input);
      return { ...handle, edit: async () => ({ rough: { kind: 'rects', rects: [{ x0: 1, y0: 1, x1: 3, y1: 2, bytes: Uint8Array.of(9, 9) }] } }) };
    });
    const seen: Array<{ maps: BakedMaps; rects: unknown }> = [];
    h.controller.onMaps((maps, _changed, rects) => seen.push({ maps: maps as BakedMaps, rects }));
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    const rough = seen[0]!.maps.rough.data;
    expect(Array.from(rough.subarray(SIZE, 2 * SIZE))).toEqual([10, 9, 9, 10]);
    expect((earlier as Uint8Array | null)![SIZE + 1]).toBe(10); // the earlier map was not changed
    expect(seen[0]!.rects).toEqual({ rough: [{ x0: 1, y0: 1, x1: 3, y1: 2, bytes: Uint8Array.of(9, 9) }] });
  });

  it('mask-bake-session R6 a reply that arrives after a load is dropped and shows nothing', async () => {
    const h = await withMasks();
    let finish: (maps: Partial<Record<'rough' | 'metal', MapResult>>) => void = () => undefined;
    h.startBakeSession.mockImplementationOnce((input) => {
      const handle = makeSessions().startBakeSession(input);
      return { ...handle, edit: () => new Promise((resolve) => (finish = resolve)) };
    });
    const shown = vi.fn();
    h.controller.onMaps(shown);
    const answer = h.controller.editRows([0], { rough: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    await h.controller.load(undefined);
    finish({ rough: { kind: 'whole', bytes: grey(1).data } });
    expect(await answer).toBe(false);
    expect(shown).not.toHaveBeenCalled();
  });
});

describe('MasksController bake session failure (mask-bake-session R12)', () => {
  it('mask-bake-session R12 a session that dies makes the edit run as the one-shot job, with the same maps shown, and the next edit starts a new session', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    h.started[0]!.fail = true;
    const seen: BakedMaps[] = [];
    h.controller.onMaps((maps) => seen.push(maps as BakedMaps));
    expect(await settled(h.controller.editRows([0], { rough: 0.4 }))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(1);
    expect(seen[0]!.rough.data[0]).toBe(111);
    expect(h.started[0]!.ended).toBe(true);
    await settled(h.controller.editRows([0], { rough: 0.5 }));
    expect(h.startBakeSession).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R12 a session that cannot start (no worker) leaves the edit to the one-shot job', async () => {
    const h = await withMasks({ startBakeSession: () => { throw new Error('no worker'); } });
    expect(await settled(h.controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R12 without a session port the edit runs as the one-shot job', async () => {
    const h = makePorts();
    delete (h.ports as { startBakeSession?: unknown }).startBakeSession;
    const controller = createMasksController(h.ports);
    await controller.bake(bakeInput);
    expect(await settled(controller.editRows([0], { rough: 0.9 }))).toBe(true);
    expect(h.bakeMaps).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R12 a bake that fails in the session and in the one-shot job keeps the maps and answers false', async () => {
    const h = await withMasks();
    await settled(h.controller.editRows([0], { rough: 0.9 }));
    h.started[0]!.fail = true;
    h.bakeMaps.mockRejectedValueOnce(new Error('bake failed'));
    const seen = vi.fn();
    h.controller.onMaps(seen);
    expect(await settled(h.controller.editRows([0], { rough: 0.4 }))).toBe(false);
    expect(seen).not.toHaveBeenCalled();
    expect(h.controller.message()).toBeNull(); // record is open: the failure shows on the state
    expect(h.controller.state()!.message).toBe('The masks could not be saved.');
  });
});

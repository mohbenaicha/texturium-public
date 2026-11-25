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
const START: BakedMaps = { rough: grey(255), metal: grey(0) };

function harness(islandCoverage?: MasksControllerPorts['islandCoverage'], dispose?: () => void) {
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
  const ports: MasksControllerPorts = {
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
    ...(islandCoverage === undefined ? {} : { islandCoverage }),
    ...(dispose === undefined ? {} : { dispose }),
  };
  return { bake, controller: createMasksController(ports) };
}

const bakeInput = { setLabels: new Uint8Array(SIZE * SIZE), hiddenTexels: null, startMaps: START, size: SIZE, plan: PLAN, setId: 'set-1' };

describe('MasksController gutter dilation (mask-mode R28)', () => {
  it('mask-mode R28 Bake masks hands the island coverage at the bake\'s size to the bake', async () => {
    const coverage = new Uint8Array(SIZE * SIZE).fill(1);
    const islandCoverage = vi.fn(() => coverage);
    const { bake, controller } = harness(islandCoverage);
    expect(await controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
    expect(islandCoverage).toHaveBeenCalledWith(SIZE);
    expect(bake).toHaveBeenCalledTimes(1);
    expect((bake.mock.calls[0] as unknown as [{ coverage?: Uint8Array }])[0].coverage).toBe(coverage);
  });

  it('mask-mode R28 a re-bake after an edit hands it the coverage again, at the record\'s size', async () => {
    const coverage = new Uint8Array(SIZE * SIZE).fill(1);
    const islandCoverage = vi.fn(() => coverage);
    const { bake, controller } = harness(islandCoverage);
    await controller.bake(bakeInput);
    bake.mockClear();
    controller.editRows([0], { rough: 0.1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(bake).toHaveBeenCalledTimes(1);
    expect((bake.mock.calls[0] as unknown as [{ coverage?: Uint8Array }])[0].coverage).toBe(coverage);
    expect(islandCoverage).toHaveBeenLastCalledWith(SIZE);
  });

  it('mask-mode R28 a model without a UV layout gives no coverage: the bake runs without the dilation', async () => {
    const { bake, controller } = harness(() => null);
    expect(await controller.bake(bakeInput)).toEqual({ ok: true, value: undefined });
    expect((bake.mock.calls[0] as unknown as [{ coverage?: Uint8Array }])[0].coverage).toBeUndefined();
  });

  it('mask-bake-session R3 disposing the controller calls the dispose port once so the coverage cache is dropped', () => {
    const dispose = vi.fn();
    const { controller } = harness(undefined, dispose);
    controller.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R28 a coverage that cannot be made fails the bake like any other bake failure and writes nothing', async () => {
    const { controller } = harness(() => {
      throw new Error('no mesh');
    });
    const outcome = await controller.bake(bakeInput);
    expect(outcome.ok).toBe(false);
  });
});

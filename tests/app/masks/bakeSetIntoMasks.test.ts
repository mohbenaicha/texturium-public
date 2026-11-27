import { describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type PixelImage } from '../../../src/materialMasks';
import { bakeSetIntoMasks } from '../../../src/app/masks/bakeSetIntoMasks';
import type { BakeMasksInput, MasksControllerPorts } from '../../../src/app/masks/masksControllerParts';

const SIZE = 2;
const TABLE = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]] });
const grey = (value: number): PixelImage => ({ width: SIZE, height: SIZE, channels: 1, data: new Uint8Array(SIZE * SIZE).fill(value) });
const INPUT: BakeMasksInput = {
  setLabels: new Uint8Array(SIZE * SIZE), hiddenTexels: null, startMaps: { rough: grey(255), metal: grey(0) }, size: SIZE, setId: 'set-1',
  plan: {
    albedoPictureId: 'a', describeModelId: 'm', userPrompt: '', palette: paletteFor(2),
    components: [{ id: 'c', name: 'Body', description: '', location: '' }, { id: 'd', name: 'Lid', description: '', location: '' }],
    matches: [{ material: 'Steel', top3: [], kind: 'embedding' }, { material: 'Steel', top3: [], kind: 'embedding' }],
  },
};

function ports() {
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [], slots: [] } })),
    saveGeneratedPicture: vi.fn(async (_project: string, _png: Blob, input: { channel: string }) => ({ ok: true as const, value: { id: `pic-${input.channel}` } })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  return {
    store,
    ports: {
      store, projectId: 'p', materials: () => [{ materialIndex: 0, materialName: 'M0' }], newId: () => 'id', now: () => 7, matchNow: async () => null,
      bake: async () => ({ rough: grey(10), metal: grey(20) }), encodeGrey: async () => new Blob(['png']), loadGrey: async () => null,
    } as unknown as MasksControllerPorts,
  };
}

describe('bakeSetIntoMasks (mask-mode R11)', () => {
  it('mask-mode R11 writes the pictures, the labels and the record, and answers what it wrote', async () => {
    const h = ports();
    const outcome = await bakeSetIntoMasks(h.ports, null, INPUT, TABLE);
    expect(outcome).toMatchObject({ ok: true, record: { setId: 'set-1', size: SIZE, roughPictureId: 'pic-rough', metalPictureId: 'pic-metal', componentIds: ['c', 'd'] } });
    expect(h.store.saveMasks).toHaveBeenCalledTimes(1);
    expect(outcome).not.toHaveProperty('notice');
  });

  it('mask-mode R11 a refused record answers "The masks could not be saved."', async () => {
    const h = ports();
    h.store.saveMasks.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } } as never);
    expect(await bakeSetIntoMasks(h.ports, null, INPUT, TABLE)).toEqual({ ok: false, error: 'The masks could not be saved.' });
  });
});

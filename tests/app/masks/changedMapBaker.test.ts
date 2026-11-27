import { describe, expect, it, vi } from 'vitest';
import type { BakedMaps, ChangedBake, PixelImage } from '../../../src/materialMasks';
import { createChangedMapBaker } from '../../../src/app/masks/changedMapBaker';
import type { BakeSessionHandle } from '../../../src/app/masks/MaskBakeSessionClient';

const SIZE = 2;
const grey = (value: number): PixelImage => ({ width: SIZE, height: SIZE, channels: 1, data: new Uint8Array(SIZE * SIZE).fill(value) });
const START: BakedMaps = { rough: grey(1), metal: grey(2) };
const INPUT = { labels: grey(0), record: { source: 'model' as const, palette: [], feather: 1, rows: [] }, edges: 'clamp' as const };
const ROUGH: ChangedBake = { maps: ['rough'], labels: [0] };
const current = () => false;

function session(edit: BakeSessionHandle['edit']) {
  const handle: BakeSessionHandle = { setGrey: vi.fn(), edit, alive: () => true, end: vi.fn() };
  return { handle, start: vi.fn(() => handle) };
}

describe('createChangedMapBaker (mask-bake-session R4, R5, R12)', () => {
  it('mask-bake-session R4 a one-shot bake of the named map leaves the other the very object it was', async () => {
    const baker = createChangedMapBaker({ bake: vi.fn(), bakeMaps: async () => ({ rough: grey(9) }) });
    const { baked, rects } = await baker.bake(INPUT, START, ROUGH, current);
    expect(baked.rough.data[0]).toBe(9);
    expect(baked.metal).toBe(START.metal);
    expect(rects).toEqual({});
  });

  it('mask-bake-session R5 one session serves two bakes, and end closes it so the next bake starts another', async () => {
    const { handle, start } = session(async () => ({}));
    const baker = createChangedMapBaker({ bake: vi.fn(), startBakeSession: start });
    await baker.bake(INPUT, START, ROUGH, current);
    await baker.bake(INPUT, START, ROUGH, current);
    expect(start).toHaveBeenCalledTimes(1);
    baker.end();
    expect(handle.end).toHaveBeenCalledTimes(1);
    await baker.bake(INPUT, START, ROUGH, current);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R12 a failed session runs the one-shot job while the record is current, and rejects once it is stale', async () => {
    const { start } = session(async () => Promise.reject(new Error('died')));
    const bake = vi.fn(async () => ({ rough: grey(9), metal: grey(8) }));
    const baker = createChangedMapBaker({ bake, startBakeSession: start });
    expect((await baker.bake(INPUT, START, ROUGH, current)).baked.rough.data[0]).toBe(9);
    bake.mockClear();
    await expect(baker.bake(INPUT, START, ROUGH, () => true)).rejects.toThrow('The masks were closed.');
    expect(bake).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { PixelImage } from '../../../src/materialMasks';
import { createLiveMapPresenter } from '../../../src/app/masks/liveMapPresenter';

const image = (value: number): PixelImage => ({ width: 2, height: 2, channels: 1, data: new Uint8Array(4).fill(value) });
const MAPS = { rough: image(1), metal: image(2) };
const IDS = { rough: 'pic-r', metal: 'pic-m' };
const SLOTS = [
  { channel: 'rough', materialIndex: 0, pictureId: 'pic-r' },
  { channel: 'rough', materialIndex: 1, pictureId: 'pic-r' },
  { channel: 'metal', materialIndex: 0, pictureId: 'pic-m' },
] as const;

interface FakeBitmap { value: number; close: ReturnType<typeof vi.fn> }

function harness(options: { replaceAnswers?: boolean[]; patchAnswers?: boolean; slots?: typeof SLOTS | readonly never[] } = {}) {
  const answers = [...(options.replaceAnswers ?? [])];
  const pending: Array<{ value: number; resolve(bitmap: FakeBitmap): void }> = [];
  const made: FakeBitmap[] = [];
  const viewport = {
    replacePictureBitmap: vi.fn<(id: string, bitmap: unknown) => boolean>(() => answers.shift() ?? false),
    setMaterialPicture: vi.fn(),
    patchPictureRects: vi.fn<(id: string, size: number, rects: unknown) => boolean>(() => options.patchAnswers ?? true),
  };
  const makeBitmap = vi.fn((map: PixelImage) => new Promise<ImageBitmap>((resolve) => {
    pending.push({ value: map.data[0]!, resolve: (bitmap) => resolve(bitmap as unknown as ImageBitmap) });
  }));
  const presenter = createLiveMapPresenter({ viewport: viewport as never, makeBitmap });
  const slots = options.slots ?? SLOTS;
  const show = (maps = MAPS, changed: readonly ('rough' | 'metal')[] = ['rough', 'metal'], rects: Parameters<typeof presenter.show>[0]['rects'] = {}) => presenter.show({ maps, changed, rects, ids: IDS, slotsOf: () => slots });
  /** Completes the oldest waiting bitmap (or the one made for `value`). */
  const finish = async (value?: number): Promise<FakeBitmap> => {
    const at = value === undefined ? 0 : pending.findIndex((entry) => entry.value === value);
    const [entry] = pending.splice(at, 1);
    const bitmap: FakeBitmap = { value: entry!.value, close: vi.fn() };
    made.push(bitmap);
    entry!.resolve(bitmap);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return bitmap;
  };
  return { viewport, makeBitmap, show, finish, made };
}

describe('live map presenter (mask-bake-session R10)', () => {
  it('mask-bake-session R10 the first result of a map is shown under <picture id>:live in every slot that shows the picture', async () => {
    const h = harness();
    h.show(MAPS, ['rough']);
    const bitmap = await h.finish();
    expect(h.viewport.replacePictureBitmap).toHaveBeenCalledWith('pic-r:live', bitmap);
    expect(h.viewport.setMaterialPicture.mock.calls).toEqual([[0, 'rough', { id: 'pic-r:live', bitmap }], [1, 'rough', { id: 'pic-r:live', bitmap }]]);
  });

  it('mask-bake-session R10 a later result replaces the texture in place and makes no new picture', async () => {
    const h = harness({ replaceAnswers: [false, true] });
    h.show(MAPS, ['rough']);
    await h.finish();
    h.viewport.setMaterialPicture.mockClear();
    h.show(MAPS, ['rough']);
    const second = await h.finish();
    expect(h.viewport.replacePictureBitmap).toHaveBeenLastCalledWith('pic-r:live', second);
    for (const [, , picture] of h.viewport.setMaterialPicture.mock.calls) expect(picture).toEqual({ id: 'pic-r:live', bitmap: second }); // only the live id: no new picture
    expect(second.close).not.toHaveBeenCalled();
  });

  it('mask-bake-session R10 a slot the picture was applied to after the first result takes the live texture on the next result', async () => {
    const h = harness({ replaceAnswers: [true] });
    h.show(MAPS, ['rough']);
    const bitmap = await h.finish();
    const later = h.viewport.setMaterialPicture.mock.calls.filter(([index]) => index === 1);
    expect(later).toEqual([[1, 'rough', { id: 'pic-r:live', bitmap }]]);
  });

  it('mask-bake-session R10 only the changed maps are turned into bitmaps', () => {
    const h = harness();
    h.show(MAPS, ['metal']);
    expect(h.makeBitmap).toHaveBeenCalledTimes(1);
    expect((h.makeBitmap.mock.calls[0] as unknown as [PixelImage])[0]).toBe(MAPS.metal);
  });

  it('mask-bake-session R10 a result older than the one already shown for the same map is dropped and its bitmap closed', async () => {
    const h = harness({ replaceAnswers: [true, true] });
    h.show({ ...MAPS, rough: image(10) }, ['rough']);
    h.show({ ...MAPS, rough: image(20) }, ['rough']);
    const newer = await h.finish(20);
    const older = await h.finish(10);
    expect(h.viewport.replacePictureBitmap).toHaveBeenCalledTimes(1);
    expect(h.viewport.replacePictureBitmap).toHaveBeenCalledWith('pic-r:live', newer);
    expect(older.close).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R10 order is kept per map: a metal result never drops a roughness result, whichever finishes first', async () => {
    const h = harness({ replaceAnswers: [true, true] });
    h.show({ rough: image(10), metal: image(30) }, ['rough']);
    h.show({ rough: image(10), metal: image(30) }, ['metal']);
    const metal = await h.finish(30);
    const rough = await h.finish(10);
    expect(h.viewport.replacePictureBitmap.mock.calls.map((call) => call[0])).toEqual(['pic-m:live', 'pic-r:live']);
    expect(metal.close).not.toHaveBeenCalled();
    expect(rough.close).not.toHaveBeenCalled();
  });

  it('mask-bake-session R10 when no slot holds the live texture any more, the bitmap is shown again for the slots that show the record picture', async () => {
    const h = harness({ replaceAnswers: [true, false] });
    h.show(MAPS, ['rough']);
    await h.finish();
    h.show(MAPS, ['rough']);
    const again = await h.finish();
    const shownAgain = h.viewport.setMaterialPicture.mock.calls.filter((call) => (call[2] as { bitmap: unknown }).bitmap === again);
    expect(shownAgain.map((call) => call.slice(0, 2))).toEqual([[0, 'rough'], [1, 'rough']]);
    expect(shownAgain[0]![2]).toEqual({ id: 'pic-r:live', bitmap: again });
  });

  it('mask-bake-session R10 when the replace fails and no slot shows the record picture, the bitmap is closed', async () => {
    const none = harness({ slots: [] });
    none.show(MAPS, ['rough']);
    expect(none.makeBitmap).not.toHaveBeenCalled(); // no slot shows the picture: no bitmap is made
    const bitmap = { close: vi.fn() };
    const viewport = { replacePictureBitmap: vi.fn(() => false), setMaterialPicture: vi.fn() };
    let holding = true;
    const presenter = createLiveMapPresenter({ viewport: viewport as never, makeBitmap: async () => bitmap as unknown as ImageBitmap });
    presenter.show({ maps: MAPS, changed: ['rough'], ids: IDS, slotsOf: () => (holding ? SLOTS : []) });
    holding = false; // the user removed the slot while the bitmap was being made
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(viewport.setMaterialPicture).not.toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  const SPARSE = { rough: [{ x0: 0, y0: 1, x1: 2, y1: 2, bytes: Uint8Array.of(5, 5) }] };

  it('mask-bake-session R10 a result that is only rectangles, after the map was shown, is patched in and makes no bitmap', async () => {
    const h = harness();
    h.show(MAPS, ['rough']);
    await h.finish();
    h.show({ ...MAPS, rough: image(7) }, ['rough'], SPARSE);
    expect(h.viewport.patchPictureRects).toHaveBeenCalledWith('pic-r:live', 2, SPARSE.rough);
    expect(h.makeBitmap).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R10 rectangles that follow a whole result not yet shown are not patched: the whole map is shown', async () => {
    const h = harness();
    h.show(MAPS, ['rough']); // its bitmap is still being made
    h.show({ ...MAPS, rough: image(7) }, ['rough'], SPARSE);
    expect(h.viewport.patchPictureRects).not.toHaveBeenCalled();
    expect(h.makeBitmap).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R10 a patch the viewport cannot make falls back to the whole map', async () => {
    const h = harness({ patchAnswers: false });
    h.show(MAPS, ['rough']);
    await h.finish();
    h.show({ ...MAPS, rough: image(7) }, ['rough'], SPARSE);
    expect(h.viewport.patchPictureRects).toHaveBeenCalledTimes(1);
    expect(h.makeBitmap).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R10 a patched result counts as shown, so a later whole result of that map is not dropped and an older one is', async () => {
    const h = harness();
    h.show(MAPS, ['rough']);
    await h.finish();
    h.show({ ...MAPS, rough: image(7) }, ['rough'], SPARSE); // patched: shown
    h.show({ ...MAPS, rough: image(8) }, ['rough']); // whole
    const bitmap = await h.finish(8);
    expect(h.viewport.replacePictureBitmap).toHaveBeenLastCalledWith('pic-r:live', bitmap);
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  it('mask-bake-session R10 when the slots that show the picture changed since the last result, the whole map is shown so the new slot takes the live texture', async () => {
    const h = harness();
    let slots: typeof SLOTS | readonly (typeof SLOTS)[number][] = SLOTS.slice(0, 1);
    const presenter = createLiveMapPresenter({ viewport: h.viewport as never, makeBitmap: h.makeBitmap });
    presenter.show({ maps: MAPS, changed: ['rough'], ids: IDS, slotsOf: () => slots });
    await h.finish();
    slots = SLOTS; // the picture was applied to a second material
    presenter.show({ maps: { ...MAPS, rough: image(7) }, changed: ['rough'], rects: SPARSE, ids: IDS, slotsOf: () => slots });
    expect(h.viewport.patchPictureRects).not.toHaveBeenCalled();
    expect(h.makeBitmap).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R10 a map whose record has no picture id yet is not shown', () => {
    const h = harness();
    const presenter = createLiveMapPresenter({ viewport: h.viewport as never, makeBitmap: h.makeBitmap });
    presenter.show({ maps: MAPS, changed: ['rough', 'metal'], ids: { rough: null, metal: null }, slotsOf: () => SLOTS });
    expect(h.makeBitmap).not.toHaveBeenCalled();
  });
});

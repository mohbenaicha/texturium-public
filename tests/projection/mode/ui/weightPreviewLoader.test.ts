import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWeightPreviewLoader } from '../../../../src/projection/mode/ui/weightPreviewLoader';
import { createFakeProjectionSession } from '../fakeProjectionSession';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(initial?: Parameters<typeof createFakeProjectionSession>[0]) {
  const session = createFakeProjectionSession(initial);
  const loader = createWeightPreviewLoader({ session });
  const shown: unknown[] = [];
  const onReady = (bitmap: ImageBitmap): void => void shown.push(bitmap);
  const previews = (): number => session.callsTo('layerWeightPreview').length;
  return { session, loader, onReady, shown, previews };
}

describe('weightPreviewLoader (mode R36, R37)', () => {
  it('R37 asks the engine only after the pointer has rested, at 192 px, and hands the bitmap over', async () => {
    const { session, loader, onReady, shown, previews } = setup();
    loader.hover(2, onReady);
    await vi.advanceTimersByTimeAsync(149);
    expect(previews()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(session.callsTo('layerWeightPreview')[0]?.args).toEqual([2, 192]);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toBe(session.bitmaps[0]);
  });

  it('R37 sweeping across cards inside the rest time makes no engine call; only the card the pointer stays on is asked', async () => {
    const { session, loader, onReady, previews } = setup();
    for (const layer of [0, 1, 2, 3]) {
      loader.hover(layer, onReady);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(previews()).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(session.callsTo('layerWeightPreview').map((call) => call.args[0])).toEqual([3]);
  });

  it('R37 leaving before the rest ends cancels the request', async () => {
    const { loader, onReady, previews } = setup();
    loader.hover(1, onReady);
    await vi.advanceTimersByTimeAsync(100);
    loader.leave(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(previews()).toBe(0);
  });

  it('R37 nothing runs while nobody hovers: no timer, no call, whatever the weights do', async () => {
    const { session, previews } = setup();
    session.applyLayerDrag({ op: 'add-remove', amount: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(previews()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('R37 a second hover with the same weight revision shows the held bitmap at once and does not call the engine', async () => {
    const { session, loader, onReady, shown, previews } = setup();
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    loader.leave(0);
    shown.length = 0;
    loader.hover(0, onReady);
    expect(shown).toEqual([session.bitmaps[0]]); // at once, before any rest
    await vi.advanceTimersByTimeAsync(1000);
    expect(previews()).toBe(1);
  });

  it('R37 switching a layer on or off is not a weight change, so the held bitmap is still used', async () => {
    const { session, loader, onReady, previews } = setup();
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    loader.leave(0);
    session.setLayerActive(0, true);
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(1000);
    expect(previews()).toBe(1);
  });

  it('R37 a changed weight revision makes one new call after the rest and closes the bitmap it replaces', async () => {
    const { session, loader, onReady, shown, previews } = setup();
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    loader.leave(0);
    session.applyLayerDrag({ op: 'add-remove', amount: 0.5 });
    shown.length = 0;
    loader.hover(0, onReady);
    expect(shown).toHaveLength(0); // the old picture is not shown as if it were current
    await vi.advanceTimersByTimeAsync(150);
    expect(previews()).toBe(2);
    expect(session.bitmaps[0]?.closed).toBe(true);
    expect(session.bitmaps[1]?.closed).toBe(false);
    expect(shown).toEqual([session.bitmaps[1]]);
  });

  it('R37 holds one bitmap per layer that was hovered and none for the others', async () => {
    const { session, loader, onReady } = setup();
    loader.hover(4, onReady);
    await vi.advanceTimersByTimeAsync(150);
    loader.leave(4);
    expect(session.bitmaps.map((bitmap) => bitmap.layer)).toEqual([4]);
  });

  it('R37 does not ask while the session is rebuilding or baking', async () => {
    const { session, loader, onReady, previews } = setup({ phase: 'baking' });
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(500);
    expect(previews()).toBe(0);
    session.setSnapshot({ phase: 'rebuilding' });
    loader.hover(1, onReady);
    await vi.advanceTimersByTimeAsync(500);
    expect(previews()).toBe(0);
  });

  it('R36 an engine error shows nothing and holds nothing, and the next hover asks again', async () => {
    const { session, loader, onReady, shown, previews } = setup();
    session.failNext('layerWeightPreview', { code: 'internal', message: 'no' });
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    expect(shown).toHaveLength(0);
    loader.leave(0);
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    expect(previews()).toBe(2);
    expect(shown).toHaveLength(1);
  });

  it('R37 dispose cancels a pending request and closes every held bitmap', async () => {
    const { session, loader, onReady, previews } = setup();
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150);
    loader.hover(1, onReady);
    loader.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(previews()).toBe(1);
    expect(session.bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('R37 a result that arrives after dispose is closed and shown nowhere', async () => {
    const { session, loader, onReady, shown } = setup();
    loader.hover(0, onReady);
    await vi.advanceTimersByTimeAsync(150); // the call is made
    loader.dispose();
    await vi.advanceTimersByTimeAsync(0);
    shown.length = 0;
    loader.hover(0, onReady); // a disposed loader does nothing
    await vi.advanceTimersByTimeAsync(500);
    expect(shown).toHaveLength(0);
    expect(session.callsTo('layerWeightPreview')).toHaveLength(1);
  });
});

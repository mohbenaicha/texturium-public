import { describe, expect, it, vi } from 'vitest';
import { createNormalViewportPort } from '../../../src/app/normal/createNormalViewportPort';

const bitmap = (): ImageBitmap => ({ width: 2, height: 2, close: vi.fn() }) as unknown as ImageBitmap;
const pixels = (side = 2) => ({ side, rgba: new Uint8ClampedArray(side * side * 4) });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('createNormalViewportPort (normal-reauthor R12, R20)', () => {
  it('normal-reauthor R12 shows the pixels by replacing the bitmap of the shown picture', async () => {
    const made = bitmap();
    const replacePictureBitmap = vi.fn(() => true);
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap }, makeBitmap: async () => made, readStoredBitmap: async () => null });
    port.showNormalPixels('n1', pixels());
    await vi.waitFor(() => expect(replacePictureBitmap).toHaveBeenCalledWith('n1', made));
    expect(made.close).not.toHaveBeenCalled();
  });

  it('normal-reauthor R12 a picture the viewport does not show gives its bitmap back to be closed here', async () => {
    const made = bitmap();
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap: () => false }, makeBitmap: async () => made, readStoredBitmap: async () => null });
    port.showNormalPixels('n1', pixels());
    await vi.waitFor(() => expect(made.close).toHaveBeenCalledTimes(1));
  });

  it('normal-reauthor R12 a slower older result never replaces a newer one: it is closed unused', async () => {
    const slow = deferred<ImageBitmap>();
    const fast = bitmap();
    const slowBitmap = bitmap();
    const replacePictureBitmap = vi.fn(() => true);
    const makers = [() => slow.promise, async () => fast];
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap }, makeBitmap: () => makers.shift()!(), readStoredBitmap: async () => null });
    port.showNormalPixels('n1', pixels());
    port.showNormalPixels('n1', pixels());
    await vi.waitFor(() => expect(replacePictureBitmap).toHaveBeenCalledWith('n1', fast));
    slow.resolve(slowBitmap);
    await vi.waitFor(() => expect(slowBitmap.close).toHaveBeenCalledTimes(1));
    expect(replacePictureBitmap).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R12 a bitmap that cannot be made leaves the viewport as it is', async () => {
    const replacePictureBitmap = vi.fn(() => true);
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap }, makeBitmap: () => Promise.reject(new Error('no canvas')), readStoredBitmap: async () => null });
    port.showNormalPixels('n1', pixels());
    await settle();
    expect(replacePictureBitmap).not.toHaveBeenCalled();
  });

  it('normal-reauthor R14 resync shows the picture as stored; nothing stored leaves the viewport as it is', async () => {
    const stored = bitmap();
    const replacePictureBitmap = vi.fn(() => true);
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap }, makeBitmap: async () => bitmap(), readStoredBitmap: async (id) => (id === 'n1' ? stored : null) });
    port.resyncNormalPicture('n1');
    await vi.waitFor(() => expect(replacePictureBitmap).toHaveBeenCalledWith('n1', stored));
    port.resyncNormalPicture('n2');
    await settle();
    expect(replacePictureBitmap).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R14 a resync overtakes a slower showing of the same picture', async () => {
    const slow = deferred<ImageBitmap>();
    const slowBitmap = bitmap();
    const stored = bitmap();
    const replacePictureBitmap = vi.fn(() => true);
    const port = createNormalViewportPort({ viewport: { replacePictureBitmap }, makeBitmap: () => slow.promise, readStoredBitmap: async () => stored });
    port.showNormalPixels('n1', pixels());
    port.resyncNormalPicture('n1');
    await vi.waitFor(() => expect(replacePictureBitmap).toHaveBeenCalledWith('n1', stored));
    slow.resolve(slowBitmap);
    await vi.waitFor(() => expect(slowBitmap.close).toHaveBeenCalledTimes(1));
    expect(replacePictureBitmap).toHaveBeenCalledTimes(1);
  });
});

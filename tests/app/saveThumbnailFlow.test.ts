import { describe, expect, it, vi } from 'vitest';
import { saveThumbnailFlow } from '../../src/app/saveThumbnailFlow';
import { storeFailure } from '../../src/projects/storeError';

const jpeg = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

describe('saveThumbnailFlow', () => {
  it('projects R7 the captured view is stored for that project and the flow says it worked', async () => {
    const picture = jpeg();
    const captureThumbnail = vi.fn(async () => picture);
    const saveThumbnail = vi.fn(async () => ({ ok: true as const, value: undefined }));
    expect(await saveThumbnailFlow('p1', { viewport: { captureThumbnail }, store: { saveThumbnail } })).toBe(true);
    expect(saveThumbnail).toHaveBeenCalledWith('p1', picture);
  });

  it('projects R4 a capture that finishes after the view closed or lost its lock is not written', async () => {
    let live = true;
    const captureThumbnail = vi.fn(async () => {
      live = false; // the view closes while the picture is being taken
      return jpeg();
    });
    const saveThumbnail = vi.fn();
    expect(await saveThumbnailFlow('p1', { viewport: { captureThumbnail }, store: { saveThumbnail }, shouldSave: () => live })).toBe(false);
    expect(saveThumbnail).not.toHaveBeenCalled();
  });

  it('projects R7 a capture that fails returns false, stores nothing and does not throw', async () => {
    const captureThumbnail = vi.fn(async (): Promise<Blob> => {
      throw new Error('Could not encode the thumbnail');
    });
    const saveThumbnail = vi.fn();
    expect(await saveThumbnailFlow('p1', { viewport: { captureThumbnail }, store: { saveThumbnail } })).toBe(false);
    expect(saveThumbnail).not.toHaveBeenCalled();
  });

  it('projects R7 a store that refuses the picture returns false', async () => {
    const captureThumbnail = vi.fn(async () => jpeg());
    const saveThumbnail = vi.fn(async () => storeFailure('quota-exceeded', 'Out of space.'));
    expect(await saveThumbnailFlow('p1', { viewport: { captureThumbnail }, store: { saveThumbnail } })).toBe(false);
  });

  it('projects R7 a store that throws returns false', async () => {
    const captureThumbnail = vi.fn(async () => jpeg());
    const saveThumbnail = vi.fn(async (): Promise<never> => {
      throw new Error('gone');
    });
    expect(await saveThumbnailFlow('p1', { viewport: { captureThumbnail }, store: { saveThumbnail } })).toBe(false);
  });
});

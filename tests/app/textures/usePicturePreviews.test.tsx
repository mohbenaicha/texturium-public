// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';

const thumbnailOfFile = vi.fn((read: () => Promise<Blob>) => () => read());
vi.mock('../../../src/viewport', () => ({ thumbnailOfFile: (...args: unknown[]) => thumbnailOfFile(...(args as [() => Promise<Blob>])) }));

const { usePicturePreviews } = await import('../../../src/app/textures/usePicturePreviews');

afterEach(() => {
  cleanup();
  thumbnailOfFile.mockClear();
});

const picture = (id: string, channel: PictureRecord['channel'] = 'albedo'): PictureRecord => ({ id, channel, blobKey: `pictures/${id}.png`, width: 1024, height: 512, createdAt: '2026-10-26T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });

describe('usePicturePreviews (textures R5, R20)', () => {
  it('textures R5 a picture gets one preview object, kept for as long as the picture is listed', () => {
    const store = { readBlob: vi.fn(async () => new Blob(['x'])) };
    const { result, rerender } = renderHook(({ pictures }) => usePicturePreviews(store, 'p1', pictures), { initialProps: { pictures: [picture('a')] } });
    const first = result.current(picture('a'));
    rerender({ pictures: [picture('a'), picture('b')] });
    expect(result.current(picture('a'))).toBe(first);
    expect(result.current(picture('b'))).not.toBe(first);
    expect(thumbnailOfFile).toHaveBeenCalledTimes(2);
  });

  it('textures R5 the preview carries the size and the colour space of the channel (albedo sRGB, the others linear)', () => {
    const store = { readBlob: vi.fn(async () => new Blob(['x'])) };
    const { result } = renderHook(() => usePicturePreviews(store, 'p1', [picture('a'), picture('n', 'normal')]));
    expect(result.current(picture('a'))).toMatchObject({ width: 1024, height: 512, colorSpace: 'srgb' });
    expect(result.current(picture('n', 'normal'))).toMatchObject({ colorSpace: 'linear' });
  });

  it('textures R20 nothing is read until a preview is asked for its picture, and the full picture is read from the store by its key', async () => {
    const readBlob = vi.fn(async () => new Blob(['png']));
    const { result } = renderHook(() => usePicturePreviews({ readBlob }, 'p1', [picture('a')]));
    expect(readBlob).not.toHaveBeenCalled();
    const blob = await result.current(picture('a')).bytes();
    expect(readBlob).toHaveBeenCalledWith('p1', 'pictures/a.png');
    expect(await blob.text()).toBe('png');
  });

  it('textures R13 a picture whose file is missing fails with the message the card shows', async () => {
    const { result } = renderHook(() => usePicturePreviews({ readBlob: async () => null }, 'p1', [picture('a')]));
    await expect(result.current(picture('a')).bytes()).rejects.toThrow('This picture could not be read.');
  });

  it('textures R5 a picture that is no longer listed is forgotten, so a later picture with that id is made again', () => {
    const store = { readBlob: vi.fn(async () => new Blob(['x'])) };
    const { result, rerender } = renderHook(({ pictures }) => usePicturePreviews(store, 'p1', pictures), { initialProps: { pictures: [picture('a')] } });
    const first = result.current(picture('a'));
    rerender({ pictures: [] });
    rerender({ pictures: [picture('a')] });
    expect(result.current(picture('a'))).not.toBe(first);
  });
});

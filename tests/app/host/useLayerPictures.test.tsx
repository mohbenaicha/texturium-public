// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { loadLayerPictures, useLayerPictures, type LayerPictureDeps } from '../../../src/app/host/useLayerPictures';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';

const cameras = [0, 1, 2, 3, 4, 5].map((layer) => ({ id: `c${layer}`, role: 'core', layerIndex: layer, imageIndex: layer === 2 ? null : layer < 2 ? 0 : 1, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 } }));
const aux = { id: 'a0', role: 'aux', imageIndex: 0, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 } };
const set = { id: 's1', images: [{ blobKey: 'img0', width: 100, height: 100 }, { blobKey: 'img1', width: 100, height: 100 }], cameras: [...cameras, aux] } as unknown as SavedSetRecord;

function fakeDeps() {
  const closed: string[] = [];
  const urls: string[] = [];
  const revoked: string[] = [];
  const deps: LayerPictureDeps = {
    readBlob: vi.fn((_project: string, key: string) => Promise.resolve(new Blob([key]))),
    decodeImage: vi.fn(async (blob: Blob) => ({ close: () => void closed.push(String(blob.size)), width: 100, height: 100 }) as unknown as ImageBitmap),
    paintPicture: vi.fn(() => Promise.resolve(new Blob(['picture']))),
    createUrl: vi.fn(() => {
      const url = `blob:picture-${urls.length}`;
      urls.push(url);
      return url;
    }),
    revokeUrl: vi.fn((url: string) => void revoked.push(url)),
  };
  return { deps, closed, urls, revoked };
}

describe('loadLayerPictures (mode R4)', () => {
  it('R4 reads each returned image once, paints one picture per core layer that has an image, none for aux or an unassigned layer', async () => {
    const { deps, urls } = fakeDeps();
    const loaded = await loadLayerPictures('p1', set, deps);
    expect(deps.readBlob).toHaveBeenCalledTimes(2);
    expect(deps.paintPicture).toHaveBeenCalledTimes(5);
    expect(loaded.urls).toEqual([urls[0], urls[1], null, urls[2], urls[3], urls[4]]);
  });

  it('R4 the decoded images are closed once the pictures are made, and release revokes every url', async () => {
    const { deps, closed, urls, revoked } = fakeDeps();
    const loaded = await loadLayerPictures('p1', set, deps);
    expect(closed).toHaveLength(2);
    loaded.release();
    expect(revoked).toEqual(urls);
  });

  it('R4 a missing or unreadable file leaves its layers without a picture and the others still get theirs', async () => {
    const { deps, urls } = fakeDeps();
    deps.readBlob = vi.fn((_project: string, key: string) => Promise.resolve(key === 'img1' ? null : new Blob([key])));
    const loaded = await loadLayerPictures('p1', set, deps);
    expect(loaded.urls).toEqual([urls[0], urls[1], null, null, null, null]);
  });
});

describe('useLayerPictures (mode R4)', () => {
  it('R4 gives the urls once loaded and revokes them when the set closes', async () => {
    const { deps, urls, revoked } = fakeDeps();
    const { result, rerender } = renderHook(({ open }: { open: SavedSetRecord | null }) => useLayerPictures('p1', open, deps), { initialProps: { open: set as SavedSetRecord | null } });
    expect(result.current).toEqual([]);
    await waitFor(() => expect(result.current).toHaveLength(6));
    rerender({ open: null });
    expect(result.current).toEqual([]);
    expect(revoked).toEqual(urls);
  });

  it('R4 a set that closes before its pictures are ready leaves no url behind', async () => {
    const { deps, urls, revoked } = fakeDeps();
    const { rerender } = renderHook(({ open }: { open: SavedSetRecord | null }) => useLayerPictures('p1', open, deps), { initialProps: { open: set as SavedSetRecord | null } });
    rerender({ open: null });
    await waitFor(() => expect(revoked).toEqual(urls));
  });
});

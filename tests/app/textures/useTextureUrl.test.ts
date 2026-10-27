// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTextureUrl } from '../../../src/app/textures/useTextureUrl';
import type { ModelTextureRecord } from '../../../src/viewport';

let urlCount = 0;
const createObjectURL = vi.fn(() => `blob:picture-${++urlCount}`);
const revokeObjectURL = vi.fn();

beforeEach(() => {
  urlCount = 0;
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  URL.createObjectURL = createObjectURL as never;
  URL.revokeObjectURL = revokeObjectURL as never;
});
afterEach(cleanup);

const picture = (bytes: () => Promise<Blob> = async () => new Blob(['png']), thumbnail: () => Promise<Blob> = async () => new Blob(['small'])): ModelTextureRecord => ({
  materialName: 'Skin',
  materialIndex: 0,
  channel: 'albedo',
  width: 8,
  height: 8,
  colorSpace: 'srgb',
  bytes,
  thumbnail,
});

describe('useTextureUrl', () => {
  it('R6 without a picture nothing is decoded and no address is given', async () => {
    const { result } = renderHook(() => useTextureUrl(undefined));
    await act(async () => undefined);
    expect(result.current).toEqual({ url: null, failed: false });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('R6 a picture is decoded into an address', async () => {
    const info = picture();
    const { result } = renderHook(() => useTextureUrl(info));
    await waitFor(() => expect(result.current.url).toBe('blob:picture-1'));
    expect(result.current.failed).toBe(false);
  });

  it('R6 asked for a thumbnail, only the thumbnail is made, never the full-size picture', async () => {
    const full = vi.fn(async () => new Blob(['png']));
    const small = vi.fn(async () => new Blob(['small']));
    const info = picture(full, small);
    const { result } = renderHook(() => useTextureUrl(info, 'thumbnail'));
    await waitFor(() => expect(result.current.url).not.toBeNull());
    expect(small).toHaveBeenCalledTimes(1);
    expect(full).not.toHaveBeenCalled();
  });

  it('R6 asked for the full picture, the thumbnail is not used', async () => {
    const small = vi.fn(async () => new Blob(['small']));
    const info = picture(undefined, small);
    const { result } = renderHook(() => useTextureUrl(info, 'full'));
    await waitFor(() => expect(result.current.url).not.toBeNull());
    expect(small).not.toHaveBeenCalled();
  });

  it('R6 a picture that cannot be decoded is reported as failed with no address', async () => {
    const info = picture(async () => {
      throw new Error('bad');
    });
    const { result } = renderHook(() => useTextureUrl(info));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.url).toBeNull();
  });

  it('R6 the address is released when the caller goes away', async () => {
    const info = picture();
    const { result, unmount } = renderHook(() => useTextureUrl(info));
    await waitFor(() => expect(result.current.url).not.toBeNull());
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picture-1');
  });

  it('R6 a different picture releases the old address and decodes the new one', async () => {
    const first = picture();
    const second = picture();
    const { result, rerender } = renderHook((props: { info: ModelTextureRecord }) => useTextureUrl(props.info), { initialProps: { info: first } });
    await waitFor(() => expect(result.current.url).toBe('blob:picture-1'));
    rerender({ info: second });
    await waitFor(() => expect(result.current.url).toBe('blob:picture-2'));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picture-1');
  });

  it('R6 a picture that finishes after the caller left leaves no address behind', async () => {
    let finish: (blob: Blob) => void = () => undefined;
    const info = picture(() => new Promise<Blob>((resolve) => void (finish = resolve)));
    const { unmount } = renderHook(() => useTextureUrl(info));
    unmount();
    await act(async () => finish(new Blob(['late'])));
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useModelDownload } from '../../src/app/useModelDownload';

afterEach(cleanup);

const project = { id: 'p1', name: 'Table', modelBlobKey: 'model.glb', pictures: [], slots: [] };
const materials = [{ index: 0, name: 'Body' }];
const store = { readBlob: vi.fn() };

function setup(options: { project?: typeof project | null; materials?: typeof materials | null; blockReason?: string | null; download?: ReturnType<typeof vi.fn> } = {}) {
  const download = options.download ?? vi.fn(async () => ({ ok: true as const }));
  const hook = renderHook((props: { blockReason: string | null }) =>
    useModelDownload({ store, project: options.project === undefined ? project : options.project, materials: options.materials === undefined ? materials : options.materials, blockReason: props.blockReason, download: download as never }),
    { initialProps: { blockReason: options.blockReason ?? null } },
  );
  return { ...hook, download };
}

describe('useModelDownload (textures R15, R16)', () => {
  it('textures R16 it is available for a shown model, and starting it runs the download with the project and its materials', async () => {
    const { result, download } = setup();
    expect(result.current.disabledReason).toBeNull();
    await act(() => result.current.start());
    expect(download).toHaveBeenCalledWith({ store, project, materials });
    expect(result.current.message).toBeNull();
    expect(result.current.downloading).toBe(false);
  });

  it('textures R16 it is disabled while the model is not shown yet', async () => {
    for (const patch of [{ project: null }, { materials: null }]) {
      const { result, download } = setup(patch);
      expect(result.current.disabledReason).toBe('The model is not shown yet.');
      await act(() => result.current.start());
      expect(download).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('textures R16 it is disabled while a set is open or a task runs, with the reason it was given', async () => {
    const { result, download } = setup({ blockReason: 'Wait for the current task to finish.' });
    expect(result.current.disabledReason).toBe('Wait for the current task to finish.');
    await act(() => result.current.start());
    expect(download).not.toHaveBeenCalled();
  });

  it('textures R16 a failure becomes the message and the button works again; the next try clears the message', async () => {
    const download = vi.fn().mockResolvedValueOnce({ ok: false, message: 'The model uses KTX2 textures.' }).mockResolvedValueOnce({ ok: true });
    const { result } = setup({ download });
    await act(() => result.current.start());
    expect(result.current.message).toBe('The model uses KTX2 textures.');
    expect(result.current.downloading).toBe(false);
    await act(() => result.current.start());
    expect(result.current.message).toBeNull();
  });

  it('textures R16 one download at a time: a second start while one runs is ignored, and the button shows it is busy', async () => {
    let finish: (value: { ok: true }) => void = () => undefined;
    const download = vi.fn(() => new Promise<{ ok: true }>((resolve) => (finish = resolve)));
    const { result } = setup({ download });
    let first!: Promise<void>;
    act(() => {
      first = result.current.start();
    });
    expect(result.current.downloading).toBe(true);
    await act(() => result.current.start());
    expect(download).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish({ ok: true });
      await first;
    });
    expect(result.current.downloading).toBe(false);
  });

  it('textures R16 a download that finishes after the view was left changes nothing', async () => {
    let finish: (value: { ok: false; message: string }) => void = () => undefined;
    const download = vi.fn(() => new Promise<{ ok: false; message: string }>((resolve) => (finish = resolve)));
    const { result, unmount } = setup({ download });
    let first!: Promise<void>;
    act(() => {
      first = result.current.start();
    });
    unmount();
    await expect((async () => { finish({ ok: false, message: 'late' }); await first; })()).resolves.toBeUndefined();
  });
});

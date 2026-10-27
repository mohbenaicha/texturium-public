// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectExport } from '../../src/app/useProjectExport';
import type { ExportOutcome } from '../../src/projects/ProjectStore';
import { storeFailure, type StoreResult } from '../../src/projects/storeError';

afterEach(cleanup);

const source = {} as Parameters<typeof useProjectExport>[0];

describe('useProjectExport', () => {
  it('R2 start exports the open project and is busy until it finishes', async () => {
    let finish: (result: StoreResult<ExportOutcome>) => void = () => undefined;
    const download = vi.fn(() => new Promise<StoreResult<ExportOutcome>>((resolve) => void (finish = resolve)));
    const { result } = renderHook(() => useProjectExport(source, { id: 'p1', name: 'Helmet' }, download));
    let running: Promise<void> = Promise.resolve();
    act(() => void (running = result.current.start()));
    expect(result.current.exporting).toBe(true);
    expect(download).toHaveBeenCalledWith(source, { id: 'p1', name: 'Helmet' });
    await act(async () => {
      finish({ ok: true, value: { omittedPictures: 0 } });
      await running;
    });
    expect(result.current.exporting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('textures R17 an export that left out pictures whose files were missing still succeeds and says how many', async () => {
    const download = vi.fn().mockResolvedValueOnce({ ok: true, value: { omittedPictures: 1 } }).mockResolvedValueOnce({ ok: true, value: { omittedPictures: 3 } });
    const { result } = renderHook(() => useProjectExport(source, { id: 'p1', name: 'Helmet' }, download));
    await act(() => result.current.start());
    expect(result.current.error).toBe('1 picture was left out of the zip because its file is missing.');
    await act(() => result.current.start());
    expect(result.current.error).toBe('3 pictures were left out of the zip because their files are missing.');
  });

  it('R2 a failed export shows its message, and the next try clears it', async () => {
    const download = vi.fn().mockResolvedValueOnce(storeFailure('aborted', 'The zip could not be written.')).mockResolvedValueOnce({ ok: true, value: { omittedPictures: 0 } });
    const { result } = renderHook(() => useProjectExport(source, { id: 'p1', name: 'Helmet' }, download));
    await act(() => result.current.start());
    expect(result.current.error).toBe('The zip could not be written.');
    await act(() => result.current.start());
    expect(result.current.error).toBeNull();
  });

  it('R2 a download that throws is shown as a failure rather than escaping', async () => {
    const download = vi.fn(async () => Promise.reject(new Error('boom')));
    const { result } = renderHook(() => useProjectExport(source, { id: 'p1', name: 'Helmet' }, download));
    await act(() => result.current.start());
    expect(result.current.error).toBe('The project could not be exported.');
    expect(result.current.exporting).toBe(false);
  });

  it('R2 with no project open start does nothing, and a second start while busy is ignored', async () => {
    const none = vi.fn();
    const idle = renderHook(() => useProjectExport(source, null, none));
    await act(() => idle.result.current.start());
    expect(none).not.toHaveBeenCalled();
    const download = vi.fn(() => new Promise<StoreResult<ExportOutcome>>(() => undefined));
    const { result } = renderHook(() => useProjectExport(source, { id: 'p1', name: 'Helmet' }, download));
    act(() => void result.current.start());
    act(() => void result.current.start());
    expect(download).toHaveBeenCalledTimes(1);
  });
});

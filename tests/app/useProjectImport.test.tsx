// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectImport } from '../../src/app/useProjectImport';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';
import { storeFailure, type StoreResult } from '../../src/projects/storeError';

afterEach(cleanup);

const target = {} as Parameters<typeof useProjectImport>[0];
const file = Object.assign(new File(['zip'], 'helmet.texturelab.zip', { type: 'application/zip' }), { stream: () => new ReadableStream<Uint8Array>() }); // jsdom's File has no stream()
const imported = { id: 'new-1', name: 'Helmet' } as ProjectRecord;

type ImportZip = NonNullable<Parameters<typeof useProjectImport>[2]>;

describe('useProjectImport', () => {
  it('projects R12 progress follows the zip function and the result line names the project', async () => {
    let report: (done: number, total: number) => void = () => undefined;
    let finish: (result: StoreResult<ProjectRecord>) => void = () => undefined;
    const importZip = vi.fn<ImportZip>((_store, _source, onProgress) => {
      report = onProgress ?? report;
      return new Promise((resolve) => void (finish = resolve));
    });
    const onImported = vi.fn();
    const { result } = renderHook(() => useProjectImport(target, onImported, importZip));
    let running: Promise<void> = Promise.resolve();
    act(() => void (running = result.current.start(file)));
    expect(result.current.importing).toBe(true);
    expect(result.current.progress).toBe(0);
    act(() => report(1, 4));
    expect(result.current.progress).toBe(0.25);
    await act(async () => {
      finish({ ok: true, value: imported });
      await running;
    });
    expect(result.current.importing).toBe(false);
    expect(result.current.progress).toBeNull();
    expect(result.current.message).toBe('Imported Helmet.');
    expect(result.current.error).toBeNull();
    expect(onImported).toHaveBeenCalledWith(imported);
  });

  it('projects R12 a refused zip shows its typed reason and reports nothing as imported', async () => {
    const importZip = vi.fn<ImportZip>().mockResolvedValue(storeFailure('corrupt', 'This file is not a project export.'));
    const onImported = vi.fn();
    const { result } = renderHook(() => useProjectImport(target, onImported, importZip));
    await act(() => result.current.start(file));
    expect(result.current.error).toBe('This file is not a project export.');
    expect(result.current.message).toBeNull();
    expect(onImported).not.toHaveBeenCalled();
  });

  it('projects R12 an import that throws is shown as a failure rather than escaping', async () => {
    const importZip = vi.fn<ImportZip>(async () => Promise.reject(new Error('boom')));
    const { result } = renderHook(() => useProjectImport(target, undefined, importZip));
    await act(() => result.current.start(file));
    expect(result.current.error).toBe('The project could not be imported.');
    expect(result.current.importing).toBe(false);
  });

  it('projects R12 only one import runs at a time, and the next start clears the old message and error', async () => {
    const importZip = vi
      .fn<ImportZip>()
      .mockResolvedValueOnce(storeFailure('corrupt', 'Bad zip.'))
      .mockImplementationOnce(() => new Promise<StoreResult<ProjectRecord>>(() => undefined));
    const { result } = renderHook(() => useProjectImport(target, undefined, importZip));
    await act(() => result.current.start(file));
    expect(result.current.error).toBe('Bad zip.');
    act(() => void result.current.start(file));
    expect(result.current.error).toBeNull();
    await act(() => result.current.start(file));
    expect(importZip).toHaveBeenCalledTimes(2);
  });
});

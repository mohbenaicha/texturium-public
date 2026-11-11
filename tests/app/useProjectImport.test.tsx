// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectImport } from '../../src/app/useProjectImport';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';

afterEach(cleanup);

const target = {} as Parameters<typeof useProjectImport>[0];
const file = Object.assign(new File(['zip'], 'helmet.texturelab.zip', { type: 'application/zip' }), { stream: () => new ReadableStream<Uint8Array>() }); // jsdom's File has no stream()
const imported = { id: 'new-1', name: 'Helmet' } as ProjectRecord;

type ImportZip = NonNullable<Parameters<typeof useProjectImport>[2]>;

describe('useProjectImport', () => {
  it('projects R12 the projection zip import runs against the given store and names the project', async () => {
    const importZip = vi.fn<ImportZip>().mockResolvedValue({ ok: true, value: imported });
    const onImported = vi.fn();
    const { result } = renderHook(() => useProjectImport(target, onImported, importZip));
    await act(() => result.current.start(file));
    expect(importZip).toHaveBeenCalledWith(target, expect.anything(), expect.any(Function));
    expect(result.current.message).toBe('Imported Helmet.');
    expect(onImported).toHaveBeenCalledWith(imported);
  });
});

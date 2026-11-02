// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOrphanSetFileSweep } from '../../../src/app/generate/useOrphanSetFileSweep';

afterEach(cleanup);

const store = () => ({ sweepOrphanSetFiles: vi.fn<(projectId: string) => Promise<{ ok: true; value: { deleted: number } }>>(async () => ({ ok: true, value: { deleted: 0 } })) });

describe('useOrphanSetFileSweep (custom R20)', () => {
  it('custom R20 a writable project is swept once when it is shown, not again on later renders', () => {
    const s = store();
    const { rerender } = renderHook((props: { enabled: boolean }) => useOrphanSetFileSweep({ store: s, projectId: 'p1', enabled: props.enabled }), { initialProps: { enabled: true } });
    rerender({ enabled: true });
    expect(s.sweepOrphanSetFiles.mock.calls).toEqual([['p1']]);
  });

  it('custom R20 a project that is read-only or not shown yet is not swept, and is swept once it can be written', () => {
    const s = store();
    const { rerender } = renderHook((props: { enabled: boolean }) => useOrphanSetFileSweep({ store: s, projectId: 'p1', enabled: props.enabled }), { initialProps: { enabled: false } });
    expect(s.sweepOrphanSetFiles).not.toHaveBeenCalled();
    rerender({ enabled: true });
    expect(s.sweepOrphanSetFiles).toHaveBeenCalledTimes(1);
  });

  it('custom R20 another project opened in the same view is swept on its own', () => {
    const s = store();
    const { rerender } = renderHook((props: { projectId: string }) => useOrphanSetFileSweep({ store: s, projectId: props.projectId, enabled: true }), { initialProps: { projectId: 'p1' } });
    rerender({ projectId: 'p2' });
    expect(s.sweepOrphanSetFiles.mock.calls).toEqual([['p1'], ['p2']]);
  });

  it('custom R20 a sweep that fails or throws is not an error: nothing blocks opening', async () => {
    const failing = { sweepOrphanSetFiles: vi.fn(async () => { throw new Error('no storage'); }) };
    expect(() => renderHook(() => useOrphanSetFileSweep({ store: failing, projectId: 'p1', enabled: true }))).not.toThrow();
    await Promise.resolve();
    expect(failing.sweepOrphanSetFiles).toHaveBeenCalledTimes(1);
  });
});

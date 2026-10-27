// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOrphanPictureSweep } from '../../../src/app/textures/useOrphanPictureSweep';

afterEach(cleanup);

const store = () => ({ sweepOrphanPictures: vi.fn(async () => ({ ok: true as const, value: { deleted: 0 } })) });

describe('useOrphanPictureSweep (textures R17)', () => {
  it('textures R17 a writable project is swept once when it is shown, not again on later renders', () => {
    const s = store();
    const { rerender } = renderHook((props: { enabled: boolean }) => useOrphanPictureSweep({ store: s, projectId: 'p1', enabled: props.enabled }), { initialProps: { enabled: true } });
    rerender({ enabled: true });
    expect(s.sweepOrphanPictures).toHaveBeenCalledTimes(1);
    expect(s.sweepOrphanPictures).toHaveBeenCalledWith('p1');
  });

  it('textures R17 a project that is read-only or not shown yet is not swept, and is swept once it can be written', () => {
    const s = store();
    const { rerender } = renderHook((props: { enabled: boolean }) => useOrphanPictureSweep({ store: s, projectId: 'p1', enabled: props.enabled }), { initialProps: { enabled: false } });
    expect(s.sweepOrphanPictures).not.toHaveBeenCalled();
    rerender({ enabled: true });
    expect(s.sweepOrphanPictures).toHaveBeenCalledTimes(1);
  });

  it('textures R17 another project opened in the same view is swept on its own', () => {
    const s = store();
    const { rerender } = renderHook((props: { projectId: string }) => useOrphanPictureSweep({ store: s, projectId: props.projectId, enabled: true }), { initialProps: { projectId: 'p1' } });
    rerender({ projectId: 'p2' });
    expect(s.sweepOrphanPictures.mock.calls).toEqual([['p1'], ['p2']]);
  });

  it('textures R17 a sweep that fails is not an error: nothing blocks opening', async () => {
    const s = { sweepOrphanPictures: vi.fn(async () => ({ ok: false as const, error: { code: 'storage-unavailable' as const, message: 'No storage.' } })) };
    expect(() => renderHook(() => useOrphanPictureSweep({ store: s, projectId: 'p1', enabled: true }))).not.toThrow();
    await Promise.resolve();
    expect(s.sweepOrphanPictures).toHaveBeenCalledTimes(1);
  });
});

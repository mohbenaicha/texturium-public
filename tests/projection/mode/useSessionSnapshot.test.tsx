// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSessionSnapshot } from '../../../src/projection/mode/useSessionSnapshot';
import { createFakeProjectionSession } from './fakeProjectionSession';

describe('useSessionSnapshot', () => {
  it('R26 it returns the session\'s current snapshot', () => {
    const session = createFakeProjectionSession({ canUndo: true });
    const { result } = renderHook(() => useSessionSnapshot(session));
    expect(result.current).toBe(session.getSnapshot());
  });

  it('R26 it renders again when the session announces a new snapshot, and not otherwise', () => {
    const session = createFakeProjectionSession();
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useSessionSnapshot(session);
    });
    const first = renders;
    act(() => session.setSnapshot({ canUndo: true }));
    expect(result.current.canUndo).toBe(true);
    expect(renders).toBe(first + 1);
    act(() => session.emit('progress', { phase: 'x', fraction: 0.1 }));
    expect(renders).toBe(first + 1);
  });

  it('R28 it shows the phase as the session reports it', () => {
    const session = createFakeProjectionSession();
    const { result } = renderHook(() => useSessionSnapshot(session));
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    expect(result.current.phase).toBe('rebuilding');
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect(result.current.phase).toBe('ready');
  });

  it('R26 it stops listening on unmount, and moves to a new session when given one', () => {
    const first = createFakeProjectionSession();
    const second = createFakeProjectionSession({ debugOn: true });
    const { result, rerender, unmount } = renderHook(({ session }) => useSessionSnapshot(session), { initialProps: { session: first } });
    expect(first.listenerCount('state-changed')).toBe(1);
    rerender({ session: second });
    expect(result.current.debugOn).toBe(true);
    expect(first.listenerCount('state-changed')).toBe(0);
    expect(second.listenerCount('state-changed')).toBe(1);
    unmount();
    expect(second.listenerCount('state-changed')).toBe(0);
  });
});

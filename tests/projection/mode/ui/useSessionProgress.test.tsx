// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSessionProgress } from '../../../../src/projection/mode/ui/useSessionProgress';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

describe('useSessionProgress', () => {
  it('R28 it gives the engine\'s latest progress while the session rebuilds', () => {
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    const { result } = renderHook(() => useSessionProgress(session));
    expect(result.current).toBeNull();
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.25 }));
    expect(result.current).toEqual({ phase: 'Rebuilding', fraction: 0.25 });
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.5 }));
    expect(result.current?.fraction).toBe(0.5);
  });

  it('R29 it gives the progress of a bake', () => {
    const session = createFakeProjectionSession({ phase: 'baking' });
    const { result } = renderHook(() => useSessionProgress(session));
    act(() => session.emit('progress', { phase: 'Baking', fraction: 0.1 }));
    expect(result.current?.phase).toBe('Baking');
  });

  it('R28 it shows nothing when the session is ready, and forgets old progress once the work is over', () => {
    const session = createFakeProjectionSession({ phase: 'ready' });
    const { result } = renderHook(() => useSessionProgress(session));
    act(() => session.emit('progress', { phase: 'Loading', fraction: 0.9 }));
    expect(result.current).toBeNull();
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.3 }));
    expect(result.current).not.toBeNull();
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect(result.current).toBeNull();
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    expect(result.current).toBeNull(); // the next rebuild does not start with the last one's number
  });

  it('R28 it stops listening when it unmounts', () => {
    const session = createFakeProjectionSession();
    const { unmount } = renderHook(() => useSessionProgress(session));
    expect(session.listenerCount('progress')).toBe(1);
    unmount();
    expect(session.listenerCount('progress')).toBe(0);
    expect(session.listenerCount('state-changed')).toBe(0);
  });

  it('R28 a session that replaces another while busy does not show the old session\'s progress', () => {
    const first = createFakeProjectionSession({ phase: 'rebuilding' });
    const second = createFakeProjectionSession({ phase: 'rebuilding' });
    const { result, rerender } = renderHook(({ session }) => useSessionProgress(session), { initialProps: { session: first } });
    act(() => first.emit('progress', { phase: 'Rebuilding', fraction: 0.7 }));
    expect(result.current?.fraction).toBe(0.7);
    rerender({ session: second });
    expect(result.current).toBeNull();
    act(() => first.emit('progress', { phase: 'Rebuilding', fraction: 0.9 })); // the old session is no longer listened to
    expect(result.current).toBeNull();
    expect(first.listenerCount('progress')).toBe(0);
  });

  it('R29 a bake that follows a rebuild with no ready in between does not start with the rebuild\'s number', () => {
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    const { result } = renderHook(() => useSessionProgress(session));
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.8 }));
    act(() => session.setSnapshot({ phase: 'baking' }));
    expect(result.current).toBeNull();
    act(() => session.emit('progress', { phase: 'Baking', fraction: 0.1 }));
    expect(result.current?.fraction).toBe(0.1);
  });
});

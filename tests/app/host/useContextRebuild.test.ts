// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useContextRebuild } from '../../../src/app/host/useContextRebuild';
import type { EngineError } from '../../../src/projection/engine/errors';

type Result = { ok: true; value: undefined } | { ok: false; error: EngineError };
const OK: Result = { ok: true, value: undefined };

function fakeViewport() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    on: vi.fn((event: string, listener: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(listener);
      return () => listeners.get(event)?.delete(listener);
    }),
    emit: (event: string) => listeners.get(event)?.forEach((listener) => listener()),
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(rebuild: () => Promise<Result>, hasSession = true) {
  const viewport = fakeViewport();
  const session = { rebuild: vi.fn(rebuild) };
  const onError = vi.fn();
  const hook = renderHook((props: { session: typeof session | null; paused?: boolean }) => useContextRebuild({ viewport: viewport as never, session: props.session as never, paused: props.paused ?? false, onError }), {
    initialProps: { session: hasSession ? session : null } as { session: typeof session | null; paused?: boolean },
  });
  return { viewport, session, onError, ...hook };
}

describe('useContextRebuild', () => {
  it('viewport R23 a restored context with a session rebuilds it once', async () => {
    const { viewport, session, onError } = setup(async () => OK);
    viewport.emit('context-restored');
    await flush();
    expect(session.rebuild).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it('viewport R23 with no set open a restore calls nothing', async () => {
    const { viewport, session, onError } = setup(async () => OK, false);
    viewport.emit('context-restored');
    await flush();
    expect(session.rebuild).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('viewport R23 a context that is lost but not restored rebuilds nothing', async () => {
    const { viewport, session } = setup(async () => OK);
    viewport.emit('context-lost');
    await flush();
    expect(session.rebuild).not.toHaveBeenCalled();
  });

  it('viewport R23 a failed rebuild reports its message', async () => {
    const { viewport, onError } = setup(async () => ({ ok: false, error: { code: 'out-of-memory', message: 'Not enough graphics memory.' } }));
    viewport.emit('context-restored');
    await flush();
    expect(onError).toHaveBeenCalledWith('Not enough graphics memory.');
  });

  it('viewport R23 a rebuild that throws reports a plain message', async () => {
    const { viewport, onError } = setup(async () => Promise.reject(new Error('internal detail')));
    viewport.emit('context-restored');
    await flush();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBe('The graphics could not be rebuilt.');
  });

  it('viewport R23 a rebuild that throws at once (not as a rejected promise) reports a plain message and breaks nothing', async () => {
    const { viewport, onError } = setup(() => {
      throw new Error('internal detail');
    });
    expect(() => viewport.emit('context-restored')).not.toThrow();
    await flush();
    expect(onError).toHaveBeenCalledWith('The graphics could not be rebuilt.');
  });

  it('viewport R23 a restore while paused rebuilds nothing, and a leave that failed (paused ends, set still open) rebuilds once', async () => {
    const { viewport, session, rerender } = setup(async () => OK);
    rerender({ session, paused: true });
    viewport.emit('context-restored');
    await flush();
    expect(session.rebuild).not.toHaveBeenCalled();
    rerender({ session, paused: false });
    await flush();
    expect(session.rebuild).toHaveBeenCalledOnce();
    rerender({ session, paused: true });
    rerender({ session, paused: false });
    await flush();
    expect(session.rebuild).toHaveBeenCalledOnce(); // nothing was missed the second time
  });

  it('viewport R23 a restore while paused is forgotten when the set is left (no session)', async () => {
    const { viewport, session, rerender } = setup(async () => OK);
    rerender({ session, paused: true });
    viewport.emit('context-restored');
    rerender({ session: null, paused: true });
    rerender({ session: null, paused: false });
    await flush();
    expect(session.rebuild).not.toHaveBeenCalled();
  });

  it('viewport R23 two restores in a row call rebuild twice', async () => {
    const { viewport, session } = setup(async () => OK);
    viewport.emit('context-restored');
    viewport.emit('context-restored');
    await flush();
    expect(session.rebuild).toHaveBeenCalledTimes(2);
  });

  it('viewport R23 the listener is removed on cleanup, and a new session is rebuilt, not the old one', async () => {
    const { viewport, session, rerender, unmount } = setup(async () => OK);
    const second = { rebuild: vi.fn(async () => OK) };
    rerender({ session: second as never });
    viewport.emit('context-restored');
    await flush();
    expect(session.rebuild).not.toHaveBeenCalled();
    expect(second.rebuild).toHaveBeenCalledOnce();
    unmount();
    expect(viewport.count('context-restored')).toBe(0);
  });

  it('viewport R23 a result that arrives after the set was left reports nothing', async () => {
    let finish: (result: Result) => void = () => undefined;
    const { viewport, onError, rerender } = setup(() => new Promise<Result>((resolve) => void (finish = resolve)));
    viewport.emit('context-restored');
    rerender({ session: null });
    finish({ ok: false, error: { code: 'internal', message: 'Late failure.' } });
    await flush();
    expect(onError).not.toHaveBeenCalled();
  });
});

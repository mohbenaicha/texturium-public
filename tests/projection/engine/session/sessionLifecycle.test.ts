import { describe, expect, it } from 'vitest';
import { SessionLifecycle } from '../../../../src/projection/engine/session/sessionLifecycle';

describe('SessionLifecycle', () => {
  it('engine R34 a new session is ready and usable', () => {
    const lifecycle = new SessionLifecycle();
    expect(lifecycle.phase).toBe('ready');
    expect(lifecycle.checkUsable()).toBeUndefined();
  });

  it('engine R30 a bake starts from ready, ends back at ready, and a second bake is refused meanwhile', () => {
    const lifecycle = new SessionLifecycle();
    expect(lifecycle.beginBake()).toBeUndefined();
    expect(lifecycle.phase).toBe('baking');
    expect(lifecycle.beginBake()).toMatchObject({ ok: false, error: { code: 'internal' } });
    lifecycle.endBake();
    expect(lifecycle.phase).toBe('ready');
  });

  it('engine R30 a baking session can still be edited, and endBake leaves any other phase alone', () => {
    const lifecycle = new SessionLifecycle();
    lifecycle.beginBake();
    expect(lifecycle.checkUsable()).toBeUndefined();
    lifecycle.enterRebuilding(); // the context was lost during the bake
    lifecycle.endBake();
    expect(lifecycle.phase).toBe('rebuilding');
  });

  it('engine R38 a session waiting for a rebuild refuses work with context-lost, and finishRebuild makes it ready', () => {
    const lifecycle = new SessionLifecycle();
    lifecycle.enterRebuilding();
    expect(lifecycle.checkUsable()).toMatchObject({ ok: false, error: { code: 'context-lost' } });
    expect(lifecycle.beginBake()).toMatchObject({ ok: false, error: { code: 'context-lost' } });
    lifecycle.finishRebuild();
    expect(lifecycle.phase).toBe('ready');
    expect(lifecycle.checkUsable()).toBeUndefined();
  });

  it('engine R38 finishRebuild changes nothing unless the session was rebuilding', () => {
    const lifecycle = new SessionLifecycle();
    lifecycle.beginBake();
    lifecycle.finishRebuild();
    expect(lifecycle.phase).toBe('baking');
  });

  it('engine R34 a closed session refuses work with aborted and never leaves that phase', () => {
    const lifecycle = new SessionLifecycle();
    lifecycle.close();
    expect(lifecycle.phase).toBe('disposed');
    expect(lifecycle.checkUsable()).toMatchObject({ ok: false, error: { code: 'aborted' } });
    expect(lifecycle.beginBake()).toMatchObject({ ok: false, error: { code: 'aborted' } });
    lifecycle.enterRebuilding();
    lifecycle.finishRebuild();
    expect(lifecycle.phase).toBe('disposed');
  });
});

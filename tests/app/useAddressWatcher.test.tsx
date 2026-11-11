// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRouteGuard } from '../../src/shell/routing/routeGuard';
import type { StartupDecision } from '../../src/app/startup';
import { useAddressWatcher } from '../../src/app/useAddressWatcher';
import { createTestStore, sampleNewProject } from '../projects/store/storeFixtures';

async function setup(startHash: string, initial: StartupDecision) {
  window.location.hash = startHash;
  const test = await createTestStore();
  await test.store.createProject(sampleNewProject({ name: 'One' }));
  await test.store.createProject(sampleNewProject({ name: 'Two' }));
  const hook = renderHook(() => useAddressWatcher(test.store, initial));
  return { ...test, hook };
}

const onProject1: StartupDecision = { route: { view: 'project', id: 'id-1' }, replaceHash: null, notice: null };
const onList: StartupDecision = { route: { view: 'list' }, replaceHash: null, notice: null };

async function goTo(hash: string): Promise<void> {
  await act(async () => {
    window.location.hash = hash;
    await new Promise((resolve) => setTimeout(resolve, 20)); // jsdom reports hashchange on a later turn
  });
}

beforeEach(() => setRouteGuard(null));
afterEach(() => {
  cleanup();
  setRouteGuard(null);
});

describe('useAddressWatcher', () => {
  it('projects R6 the first route and notice are the ones the start decided', async () => {
    const { hook } = await setup('#/projects', { ...onList, notice: 'project-not-found' });
    expect(hook.result.current.route).toEqual({ view: 'list' });
    expect(hook.result.current.notice).toBe('project-not-found');
  });

  it('projects R6 a changed address moves the route and clears the notice', async () => {
    const { hook } = await setup('#/projects', { ...onList, notice: 'project-not-found' });
    await goTo('#/settings/models');
    expect(hook.result.current.route).toEqual({ view: 'settings', section: 'models' });
    expect(hook.result.current.notice).toBeNull();
  });

  it('projects R6 the bare address typed later is rewritten, without a history entry, to the list when no project is remembered', async () => {
    const { hook } = await setup('#/settings/models', onList);
    const lengthBefore = window.history.length;
    await goTo('#/');
    await waitFor(() => expect(window.location.hash).toBe('#/projects'));
    expect(hook.result.current.route).toEqual({ view: 'list' });
    expect(window.history.length).toBe(lengthBefore + 1); // the typed address itself; the rewrite added none
  });

  it('projects R15 an unknown address lands on the list with an unknown-address notice and a clean address', async () => {
    const { hook } = await setup('#/projects', onList);
    await goTo('#/nonsense');
    await waitFor(() => expect(window.location.hash).toBe('#/projects'));
    expect(hook.result.current.route).toEqual({ view: 'list' });
    expect(hook.result.current.notice).toBe('address-unknown');
  });

  it('projects R15 a project that no longer exists lands on the list with a not-found notice', async () => {
    const { hook } = await setup('#/projects', onList);
    await goTo('#/p/ghost');
    await waitFor(() => expect(window.location.hash).toBe('#/projects'));
    expect(hook.result.current.route).toEqual({ view: 'list' });
    expect(hook.result.current.notice).toBe('project-not-found');
  });

  it('projects R15 a move away from a guarded view waits for the guard and goes ahead when it allows', async () => {
    const guard = vi.fn(async () => true);
    const { hook } = await setup('#/p/id-1', onProject1);
    setRouteGuard(guard);
    await goTo('#/projects');
    await waitFor(() => expect(hook.result.current.route).toEqual({ view: 'list' }));
    expect(guard).toHaveBeenCalledTimes(1);
  });

  it('projects R15 a move the guard refuses puts the old address back and keeps the view', async () => {
    const { hook } = await setup('#/p/id-1', onProject1);
    setRouteGuard(async () => false);
    await goTo('#/projects');
    await waitFor(() => expect(window.location.hash).toBe('#/p/id-1'));
    expect(hook.result.current.route).toEqual({ view: 'project', id: 'id-1' });
  });

  it('projects R15 the guard is not asked while the same project stays shown', async () => {
    const guard = vi.fn(async () => false);
    await setup('#/p/id-1', onProject1);
    setRouteGuard(guard);
    await goTo('#/p/id-1/');
    expect(guard).not.toHaveBeenCalled();
  });
});

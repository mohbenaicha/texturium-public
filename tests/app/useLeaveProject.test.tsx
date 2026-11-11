// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canLeaveRoute, setRouteGuard } from '../../src/shell/routing/routeGuard';
import { useLeaveProject } from '../../src/app/useLeaveProject';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import type { Viewport } from '../../src/viewport';

beforeEach(() => {
  window.location.hash = '#/p/a';
});
afterEach(cleanup);

const stored = { ok: true as const, value: undefined };

function harness(patch: { isSetOpen?: boolean; canSaveThumbnail?: boolean; leaveSet?: () => Promise<boolean> } = {}) {
  const store = { saveAppSettings: vi.fn(async () => stored), saveThumbnail: vi.fn(async () => stored) };
  const viewport = { captureThumbnail: vi.fn(async () => new Blob(['view'])) };
  const leaveSet = vi.fn(patch.leaveSet ?? (async () => true));
  const options = { store: store as unknown as ProjectStore, projectId: 'a', viewport: viewport as unknown as Viewport, canSaveThumbnail: patch.canSaveThumbnail ?? true, isSetOpen: patch.isSetOpen ?? false, leaveSet };
  const hook = renderHook(() => useLeaveProject(options));
  return { store, viewport, leaveSet, hook };
}

describe('useLeaveProject', () => {
  it('projects R5 R7 showing the list saves the thumbnail, forgets the open project and goes to the list', async () => {
    const { store, hook } = harness();
    await act(() => hook.result.current.showProjectList());
    expect(store.saveThumbnail).toHaveBeenCalledWith('a', expect.any(Blob));
    expect(store.saveAppSettings).toHaveBeenCalledWith({ lastOpenProjectId: null });
    expect(window.location.hash).toBe('#/projects');
  });

  it('projects R7 a project that cannot save a thumbnail (read-only, no model) still reaches the list without one', async () => {
    const { store, viewport, hook } = harness({ canSaveThumbnail: false });
    await act(() => hook.result.current.showProjectList());
    expect(viewport.captureThumbnail).not.toHaveBeenCalled();
    expect(store.saveThumbnail).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/projects');
  });

  it('projects R5 an open set is left first, and when it cannot be saved the person stays on the project', async () => {
    const { store, leaveSet, hook } = harness({ isSetOpen: true, leaveSet: async () => false });
    await act(() => hook.result.current.showProjectList());
    expect(leaveSet).toHaveBeenCalledOnce();
    expect(store.saveAppSettings).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/p/a');
  });

  it('settings R1 showing Settings leaves an open set, goes to API keys and keeps the project remembered with no thumbnail taken', async () => {
    const { store, viewport, leaveSet, hook } = harness({ isSetOpen: true });
    await act(() => hook.result.current.showSettings());
    expect(leaveSet).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/settings/api-keys');
    expect(store.saveAppSettings).not.toHaveBeenCalled();
    expect(viewport.captureThumbnail).not.toHaveBeenCalled();
  });

  it('settings R1 when the open set cannot be left, Settings does not open', async () => {
    const { hook } = harness({ isSetOpen: true, leaveSet: async () => false });
    await act(() => hook.result.current.showSettings());
    expect(window.location.hash).toBe('#/p/a');
  });

  it('projects R5 the mode takes no edits while the set is being saved on the way out, and edits resume if the person stays', async () => {
    let finish: (left: boolean) => void = () => undefined;
    const { hook } = harness({ isSetOpen: true, leaveSet: () => new Promise<boolean>((resolve) => void (finish = resolve)) });
    expect(hook.result.current.leavingForList).toBe(false);
    let leaving: Promise<void> = Promise.resolve();
    act(() => {
      leaving = hook.result.current.showProjectList();
    });
    expect(hook.result.current.leavingForList).toBe(true);
    await act(async () => {
      finish(false);
      await leaving;
    });
    expect(hook.result.current.leavingForList).toBe(false);
  });

  it('projects R15 the buttons have already left the project, so the address guard lets their own move through once and then asks again', async () => {
    const { hook } = harness({ isSetOpen: true });
    setRouteGuard(async () => false);
    await act(() => hook.result.current.showProjectList());
    expect(await canLeaveRoute()).toBe(true);
    expect(await canLeaveRoute()).toBe(false);
    window.location.hash = '#/p/a';
    await act(() => hook.result.current.showSettings());
    expect(await canLeaveRoute()).toBe(true);
    setRouteGuard(null);
  });

  it('projects R5 a view that was left while the set was saving does not move the address', async () => {
    let finish: (left: boolean) => void = () => undefined;
    const { store, hook } = harness({ isSetOpen: true, leaveSet: () => new Promise<boolean>((resolve) => void (finish = resolve)) });
    let leaving: Promise<void> = Promise.resolve();
    act(() => {
      leaving = hook.result.current.showProjectList();
    });
    hook.unmount();
    finish(true);
    await leaving;
    expect(window.location.hash).toBe('#/p/a');
    expect(store.saveAppSettings).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectLeaving } from '../../../src/app/projectView/useProjectLeaving';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import { canLeaveRoute, setRouteGuard } from '../../../src/shell/routing/routeGuard';

const wiring = vi.hoisted(() => ({
  log: [] as string[],
  setNotice: vi.fn(),
  leaveArgs: undefined as undefined | { isSetOpen: boolean; leaveSet(): Promise<boolean> },
}));
vi.mock('../../../src/generation', () => ({ generateStore: { getState: () => ({ setNotice: wiring.setNotice }) } }));
vi.mock('../../../src/app/useLeaveProject', () => ({
  useLeaveProject: (args: { isSetOpen: boolean; leaveSet(): Promise<boolean> }) => {
    wiring.leaveArgs = args;
    return { leavingForList: true, showProjectList: async () => void wiring.log.push('list'), showSettings: async () => void wiring.log.push('settings') };
  },
}));

const mount = ({ setOpen = false, left = true, taskBlock = null as string | null, editorLets = true } = {}) =>
  renderHook(() =>
    useProjectLeaving({
      store: {} as ProjectStore,
      projectId: 'p1',
      viewport: null,
      canSaveThumbnail: true,
      host: { open: setOpen ? ({} as never) : null, leave: async () => (wiring.log.push('leave'), left) },
      taskBlock,
      requestEditorLeave: async () => (wiring.log.push('editor'), editorLets),
      flushPendingSaves: async () => void wiring.log.push('flush'),
    }),
  );

beforeEach(() => {
  wiring.log.length = 0;
  wiring.setNotice.mockClear();
  setRouteGuard(null);
});
afterEach(cleanup);

describe('useProjectLeaving', () => {
  it.each([
    ['a running task', { setOpen: true, taskBlock: 'wait' }, false, []],
    ['an editor that keeps its edits', { setOpen: true, editorLets: false }, false, ['editor']],
    ['a set that cannot be left', { setOpen: true, left: false }, false, ['editor', 'leave']],
    ['a set that is left', { setOpen: true }, true, ['editor', 'leave', 'flush']],
    ['no open set', {}, true, ['editor', 'flush']],
  ])('projects R15 mesh edit R4 the route guard with %s', async (_name, options, allowed, log) => {
    mount(options);
    await expect(act(canLeaveRoute)).resolves.toBe(allowed);
    expect(wiring.log).toEqual(log);
    expect(wiring.setNotice.mock.calls).toEqual('taskBlock' in options ? [['wait']] : []);
  });

  it('projects R13 R15 leaving a set for a button saves only once the set is left', async () => {
    mount({ setOpen: true });
    expect(wiring.leaveArgs?.isSetOpen).toBe(true);
    await expect(wiring.leaveArgs?.leaveSet()).resolves.toBe(true);
    expect(wiring.log).toEqual(['leave', 'flush']);
    wiring.log.length = 0;
    cleanup();
    mount({ setOpen: true, left: false });
    await expect(wiring.leaveArgs?.leaveSet()).resolves.toBe(false);
    expect(wiring.log).toEqual(['leave']);
  });

  it('projects R13 the buttons save first and ask neither the task nor the editor', async () => {
    const hook = mount({ taskBlock: 'wait', editorLets: false });
    expect(hook.result.current.leavingForList).toBe(true);
    hook.result.current.showProjectList();
    await waitFor(() => expect(wiring.log).toEqual(['flush', 'list']));
    wiring.log.length = 0;
    hook.result.current.showSettings();
    await waitFor(() => expect(wiring.log).toEqual(['flush', 'settings']));
  });
});

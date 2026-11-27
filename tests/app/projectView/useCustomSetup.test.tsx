// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCustomSetup, useCustomSetupCloseRules } from '../../../src/app/projectView/useCustomSetup';
import type { ProjectStore } from '../../../src/projects/ProjectStore';

const wiring = vi.hoisted(() => ({ setMode: vi.fn() }));
vi.mock('../../../src/generation', () => ({ generateStore: { getState: () => ({ setMode: wiring.setMode }) } }));

const STORE = {} as ProjectStore;

interface Props {
  projectId: string;
  taskRunning: boolean;
  openSet: object | null;
  engineModelReady: boolean;
}
const READY: Props = { projectId: 'p1', taskRunning: false, openSet: null, engineModelReady: true };

const mount = () =>
  renderHook(
    (props: Props) => {
      const setup = useCustomSetup({ store: STORE, projectId: props.projectId, materials: null, textures: null });
      useCustomSetupCloseRules({ setup, projectId: props.projectId, taskRunning: props.taskRunning, openSet: props.openSet as never, engineModelReady: props.engineModelReady });
      return setup;
    },
    { initialProps: READY },
  );

beforeEach(() => wiring.setMode.mockClear());
afterEach(cleanup);

describe('useCustomSetup', () => {
  it('custom R2 opens on show and closes on close, without touching the generation mode', () => {
    const hook = mount();
    expect(hook.result.current.open).toBe(false);
    act(() => hook.result.current.show());
    expect(hook.result.current.open).toBe(true);
    act(() => hook.result.current.close());
    expect(hook.result.current.open).toBe(false);
    expect(wiring.setMode).not.toHaveBeenCalled();
  });

  it.each([
    ['a task runs', { taskRunning: true }],
    ['a set opens', { openSet: {} }],
    ['the engine model is lost', { engineModelReady: false }],
  ])('custom R1 R30 the overlay closes and the panel returns to Standard when %s', (_name, change) => {
    const hook = mount();
    act(() => hook.result.current.show());
    hook.rerender({ ...READY, ...change });
    expect(hook.result.current.open).toBe(false);
    expect(wiring.setMode.mock.calls).toEqual([['standard']]);
  });

  it('custom R2 the overlay closes when another project is shown', () => {
    const hook = mount();
    act(() => hook.result.current.show());
    hook.rerender({ ...READY, projectId: 'p2' });
    expect(hook.result.current.open).toBe(false);
  });

  it('mask-generation R23 with no materials yet the albedo read says the model is not ready', async () => {
    const hook = mount();
    await expect(hook.result.current.loadMaskAlbedo()).resolves.toEqual({ ok: false, error: { category: 'engine', retryable: false, message: 'The model is not ready yet.' } });
  });
});

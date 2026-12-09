// @vitest-environment jsdom
// When the Generate panel is told about the scene and loses the enhancer snapshot, and in which order a project change does it. Observed through the host.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createGenerateStore, type GenerateState } from '../../../src/generation';
import { failureOf, harness, runOf } from './generateHostHarness';

afterEach(cleanup);

// Records the two writes of the scene sync on a panel, in the order they happen.
function recordWrites(panel: ReturnType<typeof createGenerateStore>): string[] {
  const order: string[] = [];
  const { setEnhancerSnapshot, setSceneState } = panel.getState();
  panel.setState({
    setEnhancerSnapshot: (snapshot: Parameters<GenerateState['setEnhancerSnapshot']>[0]) => {
      order.push('snapshot');
      setEnhancerSnapshot(snapshot);
    },
    setSceneState: (scene: Parameters<GenerateState['setSceneState']>[0]) => {
      order.push('scene');
      setSceneState(scene);
    },
  });
  return order;
}

describe('useGenerateHost: scene sync (generate R18, R41)', () => {
  it('generate R41 opening a project drops the snapshot before the panel is told about the scene', () => {
    const h = harness();
    const panel = createGenerateStore();
    const order = recordWrites(panel);
    renderHook(() => useGenerateHost({ ...h.options, panel }));
    expect(order).toEqual(['snapshot', 'scene']);
  });

  it('generate R41 another project with another scene drops the snapshot first, then writes the scene', () => {
    const h = harness();
    const order = recordWrites(h.panel);
    h.rerender({ projectId: 'b', canWrite: false });
    expect(order).toEqual(['snapshot', 'scene']);
  });

  it('generate R19 R41 the failed run is already forgotten when the snapshot of the earlier project is dropped', async () => {
    const h = harness();
    const masks = runOf('masks');
    h.choose(masks);
    await h.finish(await h.starts('onGenerate'), failureOf(masks, masks.checkpoint()));
    const drop = h.panel.getState().setEnhancerSnapshot;
    let pressed = false;
    h.panel.setState({
      setEnhancerSnapshot: (snapshot) => {
        if (!pressed) {
          pressed = true;
          h.hook.result.current.onRetry();
        }
        drop(snapshot);
      },
    });
    act(() => h.rerender({ projectId: 'b' }));
    await waitFor(() => expect(h.calls).toHaveLength(2));
    expect(h.calls[1]!.flow).toBe('albedo');
    expect(h.calls[1]!.inputs.resume).toBeUndefined();
  });

  it('generate R41 another panel loses its snapshot; a change of the scene alone does not drop one', () => {
    const h = harness();
    const snapshot = { key: 'k' } as never;
    act(() => h.panel.getState().setEnhancerSnapshot(snapshot));
    h.rerender({ canWrite: false });
    expect(h.panel.getState().enhancerSnapshot).toBe(snapshot);
    const other = createGenerateStore();
    other.getState().setEnhancerSnapshot(snapshot);
    h.rerender({ panel: other });
    expect(other.getState().enhancerSnapshot).toBeNull();
  });

  it('generate R18 R20 the panel is told about the scene again only when something in it changes', () => {
    const h = harness();
    const write = vi.fn(h.panel.getState().setSceneState);
    h.panel.setState({ setSceneState: write });
    const options: GenerateHostOptions = h.options;
    h.rerender({ project: { ...options.project! }, host: { ...h.host }, materials: [...options.materials!], textures: [] });
    expect(write).not.toHaveBeenCalled();
    const changes: Partial<GenerateHostOptions>[] = [
      { host: { ...h.host, busy: true } },
      { canWrite: false },
      { normalPanelOpen: true },
      { engineModel: null },
      { materials: null },
      { project: { ...options.project!, mesh: { ...options.project!.mesh, uvSource: 'none' } } },
    ];
    for (const [index, change] of changes.entries()) {
      h.rerender(change);
      expect(write.mock.calls.length, `change ${index}`).toBeGreaterThan(index);
    }
  });
});

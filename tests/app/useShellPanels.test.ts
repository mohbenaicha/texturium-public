// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shellStore } from '../../src/app/shellStore';
import { useShellPanels } from '../../src/app/useShellPanels';

beforeEach(() => shellStore.setState({ leftTab: 'textures', shadingMode: 'lit', uvZoom: 100, uvOverlay: 'none' }));
afterEach(cleanup);

describe('useShellPanels', () => {
  it('R5 R4 the panel state starts as Textures tab and lit shading', () => {
    const { result } = renderHook(() => useShellPanels());
    expect(result.current).toMatchObject({ leftTab: 'textures', shadingMode: 'lit' });
  });

  it('R5 the setters change what the view reads', () => {
    const { result } = renderHook(() => useShellPanels());
    act(() => {
      result.current.setLeftTab('uv');
      result.current.setShadingMode('normal');
    });
    expect(result.current).toMatchObject({ leftTab: 'uv', shadingMode: 'normal' });
  });

  it('R7 a UV zoom or overlay change does not re-render the project view', () => {
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useShellPanels();
    });
    const before = renders;
    act(() => {
      shellStore.getState().setUvZoom(250);
      shellStore.getState().setUvOverlay('coverage');
    });
    expect(renders).toBe(before);
  });

  it('R5 a change made outside the hook (another part of the app) reaches it', () => {
    const { result } = renderHook(() => useShellPanels());
    act(() => shellStore.getState().setLeftTab('projections'));
    expect(result.current.leftTab).toBe('projections');
  });
});

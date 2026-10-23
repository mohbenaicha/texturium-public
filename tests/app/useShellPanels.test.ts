// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shellStore } from '../../src/app/shellStore';
import { useShellPanels } from '../../src/app/useShellPanels';

beforeEach(() => shellStore.setState({ leftTab: 'textures', shadingMode: 'lit', textureOverlay: null, uvZoom: 100, uvOverlay: 'none' }));
afterEach(cleanup);

describe('useShellPanels', () => {
  it('R5 R4 the panel state starts as Textures tab, lit shading, no enlarged picture, 100% UV zoom and no overlay', () => {
    const { result } = renderHook(() => useShellPanels());
    expect(result.current).toMatchObject({ leftTab: 'textures', shadingMode: 'lit', textureOverlay: null, uvZoom: 100, uvOverlay: 'none' });
  });

  it('R5 R7 the setters change what the view reads', () => {
    const { result } = renderHook(() => useShellPanels());
    act(() => {
      result.current.setLeftTab('uv');
      result.current.setShadingMode('normal');
      result.current.setUvZoom(250);
      result.current.setUvOverlay('coverage');
    });
    expect(result.current).toMatchObject({ leftTab: 'uv', shadingMode: 'normal', uvZoom: 250, uvOverlay: 'coverage' });
  });

  it('R6 opening a picture shows its index and closing it clears it', () => {
    const { result } = renderHook(() => useShellPanels());
    act(() => result.current.openTexture(3));
    expect(result.current.textureOverlay).toBe(3);
    act(() => result.current.closeTexture());
    expect(result.current.textureOverlay).toBeNull();
  });

  it('R5 a change made outside the hook (another part of the app) reaches it', () => {
    const { result } = renderHook(() => useShellPanels());
    act(() => shellStore.getState().setLeftTab('projections'));
    expect(result.current.leftTab).toBe('projections');
  });
});

import { describe, expect, it } from 'vitest';
import { createShellStore } from '../../src/app/shellStore';

describe('shell store', () => {
  it('R5 the left panel starts on Textures', () => {
    expect(createShellStore().getState().leftTab).toBe('textures');
  });

  it('R5 choosing a tab changes the left tab', () => {
    const store = createShellStore();
    store.getState().setLeftTab('uv');
    expect(store.getState().leftTab).toBe('uv');
    store.getState().setLeftTab('projections');
    expect(store.getState().leftTab).toBe('projections');
  });

  it('R4 the shading mode starts as lit and can be changed', () => {
    const store = createShellStore();
    expect(store.getState().shadingMode).toBe('lit');
    store.getState().setShadingMode('rough');
    expect(store.getState().shadingMode).toBe('rough');
  });

  it('R6 no texture card is open at first; opening one remembers which, closing clears it', () => {
    const store = createShellStore();
    expect(store.getState().textureOverlay).toBeNull();
    store.getState().openTexture(3);
    expect(store.getState().textureOverlay).toBe(3);
    store.getState().closeTexture();
    expect(store.getState().textureOverlay).toBeNull();
  });

  it('R7 the UV zoom starts at 100% with no overlay, and both can be changed', () => {
    const store = createShellStore();
    expect(store.getState().uvZoom).toBe(100);
    expect(store.getState().uvOverlay).toBe('none');
    store.getState().setUvZoom(300);
    store.getState().setUvOverlay('coverage');
    expect(store.getState().uvZoom).toBe(300);
    expect(store.getState().uvOverlay).toBe('coverage');
  });

  it('R4 two stores keep separate state', () => {
    const first = createShellStore();
    const second = createShellStore();
    first.getState().setLeftTab('uv');
    expect(second.getState().leftTab).toBe('textures');
  });
});

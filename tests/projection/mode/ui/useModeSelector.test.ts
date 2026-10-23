// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { useModeSelector } from '../../../../src/projection/mode/ui/useModeSelector';

afterEach(cleanup);

describe('useModeSelector', () => {
  it('R5 it reads one value of the mode store and follows its changes', () => {
    const store = createModeStore();
    const { result } = renderHook(() => useModeSelector(store, (state) => state.mode));
    expect(result.current).toBe('brush');
    act(() => store.getState().toggleMode());
    expect(result.current).toBe('layer');
  });

  it('R5 a change to another part of the store does not re-render the reader', () => {
    const store = createModeStore();
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useModeSelector(store, (state) => state.mode);
    });
    const before = renders;
    act(() => store.getState().setBrush({ sizePx: 120 }));
    expect(renders).toBe(before);
  });

  it('R5 two stores stay apart: a reader sees only the store it was given', () => {
    const first = createModeStore();
    const second = createModeStore();
    const { result } = renderHook(() => useModeSelector(first, (state) => state.activeLayers[2]));
    act(() => second.getState().toggleLayerActive(2));
    expect(result.current).toBe(false);
    act(() => first.getState().toggleLayerActive(2));
    expect(result.current).toBe(true);
  });
});

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDevicePixelRatio } from '../../../src/app/uv/useDevicePixelRatio';

type WindowWithMedia = { matchMedia?: unknown };
const listeners = new Set<() => void>();

function stubScreen(ratio: number, withMatchMedia = true): void {
  Object.defineProperty(window, 'devicePixelRatio', { value: ratio, configurable: true, writable: true });
  (window as unknown as WindowWithMedia).matchMedia = withMatchMedia
    ? () => ({
        addEventListener: (_type: 'change', listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: 'change', listener: () => void) => listeners.delete(listener),
      })
    : undefined;
}

const moveToScreen = (ratio: number): void => {
  window.devicePixelRatio = ratio;
  [...listeners].forEach((listener) => listener());
};

afterEach(() => {
  cleanup();
  listeners.clear();
  delete (window as unknown as WindowWithMedia).matchMedia;
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true, writable: true });
});

describe('useDevicePixelRatio', () => {
  it('R7 starts at the screen\'s pixel ratio', () => {
    stubScreen(2);
    expect(renderHook(() => useDevicePixelRatio()).result.current).toBe(2);
  });

  it('R7 a ratio of zero (unknown) counts as 1', () => {
    stubScreen(0);
    expect(renderHook(() => useDevicePixelRatio()).result.current).toBe(1);
  });

  it('R7 follows the ratio when the window moves to another monitor or the browser zoom changes, again and again', () => {
    stubScreen(1);
    const { result } = renderHook(() => useDevicePixelRatio());
    act(() => moveToScreen(2));
    expect(result.current).toBe(2);
    act(() => moveToScreen(1.5));
    expect(result.current).toBe(1.5);
  });

  it('R7 a browser without matchMedia keeps the ratio it started with', () => {
    stubScreen(2, false);
    const { result } = renderHook(() => useDevicePixelRatio());
    expect(result.current).toBe(2);
  });

  it('R7 stops listening when the view goes away', () => {
    stubScreen(1);
    const { unmount } = renderHook(() => useDevicePixelRatio());
    expect(listeners.size).toBe(1);
    unmount();
    expect(listeners.size).toBe(0);
  });
});

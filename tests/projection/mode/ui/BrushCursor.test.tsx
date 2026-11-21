// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { BrushCursor } from '../../../../src/projection/mode/ui/BrushCursor';
import { createFakeViewportHandle } from '../fakeViewportHandle';

afterEach(cleanup);

// A frame clock the test turns by hand: pointer work waits for it, as in the app.
function createManualClock() {
  let next: FrameRequestCallback | null = null;
  return {
    requestAnimationFrame: (callback: FrameRequestCallback): number => {
      next = callback;
      return 1;
    },
    cancelAnimationFrame: (): void => {
      next = null;
    },
    frame: (): void => {
      const callback = next;
      next = null;
      callback?.(0);
    },
    isWaiting: (): boolean => next !== null,
  };
}

function setup(options: { strokeRadiusWorld?: number | null } = {}) {
  const store = createModeStore();
  const handle = createFakeViewportHandle();
  const clock = createManualClock();
  let strokeRadiusWorld: number | null = options.strokeRadiusWorld ?? null;
  const view = render(<BrushCursor handle={handle} store={store} strokeRadiusWorld={() => strokeRadiusWorld} clock={clock} />);
  const move = (clientX: number, clientY: number): void => {
    act(() => {
      handle.canvasElement.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }));
      clock.frame();
    });
  };
  const radius = (part: 'outer' | 'inner'): number => Number(document.querySelector(`[data-part="${part}"]`)?.getAttribute('r'));
  return { store, handle, clock, move, radius, setStroke: (value: number | null) => void (strokeRadiusWorld = value), ...view };
}

describe('BrushCursor', () => {
  it('R21 shows nothing before the pointer has moved over the canvas', () => {
    setup();
    expect(screen.queryByTestId('brush-cursor')).toBeNull();
  });

  it('R21 the outer circle is the brush size in pixels and the number in the middle is the strength', () => {
    const { store, move, radius } = setup();
    store.getState().setBrush({ sizePx: 80, strength: 73 });
    move(200, 150);
    expect(radius('outer')).toBe(80);
    expect(screen.getByTestId('brush-cursor').textContent).toBe('73');
  });

  it('R21 the inner circle is hardness x the outer one and grows toward the rim as the brush gets harder', () => {
    const { store, move, radius } = setup();
    store.getState().setBrush({ sizePx: 100, softness: 0.5 });
    move(200, 150);
    expect(radius('inner')).toBe(50);
    act(() => store.getState().setBrush({ softness: 0.2 }));
    expect(radius('inner')).toBe(80);
    act(() => store.getState().setBrush({ softness: 1 }));
    expect(radius('inner')).toBe(0);
  });

  it('R21 the circle is centred on the pointer, measured from the canvas corner', () => {
    const { move } = setup();
    move(210, 120); // the canvas starts at (10, 20)
    const cursor = screen.getByTestId('brush-cursor');
    expect(cursor.style.left).toBe('200px');
    expect(cursor.style.top).toBe('100px');
  });

  it('R22 with no stroke the circle is the size in pixels at any zoom; during a stroke it keeps its world size and follows zoom', () => {
    const { handle, move, radius, setStroke } = setup();
    handle.pxPerWorld = 200;
    move(200, 150);
    expect(radius('outer')).toBe(60);
    setStroke(0.6); // a stroke started at the old zoom of 100 px per unit
    act(() => handle.moveCamera());
    expect(radius('outer')).toBe(120);
    handle.pxPerWorld = 50;
    act(() => handle.moveCamera());
    expect(radius('outer')).toBe(30);
  });

  it('R22 with no model under the pointer the circle is still the plain brush size', () => {
    const { handle, move, radius } = setup();
    handle.hitsModel = () => false;
    move(200, 150);
    expect(radius('outer')).toBe(60);
  });

  it('R21 many pointer moves in one frame cost one pick', () => {
    const { handle, clock } = setup();
    act(() => {
      for (let i = 0; i < 20; i += 1) handle.canvasElement.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + i, clientY: 100 }));
    });
    expect(handle.pickCount()).toBe(0);
    expect(clock.isWaiting()).toBe(true);
    act(() => clock.frame());
    expect(handle.pickCount()).toBe(1);
  });

  it('R21 a camera change and a waiting pointer frame together cost one pick', () => {
    const { handle, clock, move } = setup();
    move(200, 150);
    const before = handle.pickCount();
    act(() => {
      handle.canvasElement.dispatchEvent(new MouseEvent('pointermove', { clientX: 220, clientY: 150 }));
      handle.moveCamera();
    });
    expect(handle.pickCount()).toBe(before + 1);
    act(() => clock.frame()); // the frame that was waiting has been taken over
    expect(handle.pickCount()).toBe(before + 1);
    expect(clock.isWaiting()).toBe(false);
  });

  it('R21 when the handle is replaced the old circle goes until the new canvas sees the pointer', () => {
    const store = createModeStore();
    const first = createFakeViewportHandle();
    const second = createFakeViewportHandle();
    const clock = createManualClock();
    const view = render(<BrushCursor handle={first} store={store} strokeRadiusWorld={() => null} clock={clock} />);
    act(() => {
      first.canvasElement.dispatchEvent(new MouseEvent('pointermove', { clientX: 200, clientY: 150 }));
      clock.frame();
    });
    expect(screen.queryByTestId('brush-cursor')).not.toBeNull();
    view.rerender(<BrushCursor handle={second} store={store} strokeRadiusWorld={() => null} clock={clock} />);
    expect(screen.queryByTestId('brush-cursor')).toBeNull();
    expect(first.cameraListenerCount()).toBe(0);
    expect(second.cameraListenerCount()).toBe(1);
  });

  it('R21 the circle goes away when the pointer leaves the canvas and comes back with the next move', () => {
    const { handle, move } = setup();
    move(200, 150);
    act(() => void handle.canvasElement.dispatchEvent(new MouseEvent('pointerleave')));
    expect(screen.queryByTestId('brush-cursor')).toBeNull();
    move(220, 150);
    expect(screen.queryByTestId('brush-cursor')).not.toBeNull();
  });

  it('R6 the cursor is for Brush mode only', () => {
    const { store, move } = setup();
    move(200, 150);
    act(() => store.getState().toggleMode());
    expect(screen.queryByTestId('brush-cursor')).toBeNull();
    act(() => store.getState().toggleMode());
    expect(screen.queryByTestId('brush-cursor')).not.toBeNull();
  });

  it('R21 it lets pointer input through to the canvas', () => {
    const { move } = setup();
    move(200, 150);
    expect(screen.getByTestId('brush-cursor').style.pointerEvents).toBe('none');
  });

  it('R21 it stops listening when it unmounts', () => {
    const { handle, unmount, clock } = setup();
    expect(handle.cameraListenerCount()).toBe(1);
    unmount();
    expect(handle.cameraListenerCount()).toBe(0);
    handle.canvasElement.dispatchEvent(new MouseEvent('pointermove', { clientX: 5, clientY: 5 }));
    expect(clock.isWaiting()).toBe(false);
  });
});

describe('BrushCursor in a mask set (mask-mode R7)', () => {
  it('mask-mode R7 the cursor shows the size circle only: no inner circle and no strength number', () => {
    const { store, move, radius } = setup();
    act(() => store.getState().enterSet([true, false, false, false, false, false], 'mask'));
    act(() => store.getState().setBrush({ sizePx: 90 }));
    move(200, 150);
    expect(radius('outer')).toBe(90);
    expect(document.querySelector('[data-part="inner"]')).toBeNull();
    expect(screen.getByTestId('brush-cursor').textContent).toBe('');
  });
});

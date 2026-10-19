// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { AccentOverlay } from '../../../../src/projection/mode/ui/AccentOverlay';
import { createFakeViewportHandle } from '../fakeViewportHandle';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CORE = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];

function setup() {
  const store = createModeStore();
  const handle = createFakeViewportHandle();
  const view = render(<AccentOverlay handle={handle} store={store} viewDirections={CORE} />);
  const accents = (): string[] => [...document.querySelectorAll('[data-accent]')].map((chip) => chip.getAttribute('data-accent') ?? '');
  const press = (button: number): void => void act(() => void handle.canvasElement.dispatchEvent(new MouseEvent('pointerdown', { button, bubbles: true })));
  const release = (button: number): void => void act(() => void window.dispatchEvent(new MouseEvent('pointerup', { button })));
  const look = (x: number, y: number, z: number): void => {
    // The viewport reports the way the camera looks; the fake hands the listeners a fixed vector, so deliver ours directly.
    act(() => handle.deliverCameraDirection(new Vector3(x, y, z).normalize()));
  };
  return { ...view, store, handle, accents, press, release, look, container: () => screen.getByTestId('accent-overlay') };
}

describe('AccentOverlay', () => {
  it('R18 shows six numbered chips, none lit at first', () => {
    const { accents, container } = setup();
    expect(accents()).toEqual(['none', 'none', 'none', 'none', 'none', 'none']);
    expect([...container().children].map((chip) => chip.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(container().getAttribute('aria-hidden')).toBe('true');
  });

  it('R18 the background channel lights every active layer and follows the flags', () => {
    const { store, accents, container } = setup();
    act(() => store.getState().setActiveLayers([true, false, true, false, false, false]));
    expect(container().getAttribute('data-channel')).toBe('background');
    expect(accents()).toEqual(['background', 'none', 'background', 'none', 'none', 'none']);
    act(() => store.getState().toggleLayerActive(1));
    expect(accents()[1]).toBe('background');
  });

  it('R18 holding the right button switches to the border channel: the three closest cameras, no background', () => {
    const { store, accents, container, press, look } = setup();
    act(() => store.getState().setActiveLayers([false, false, false, true, true, true]));
    look(-1, -1, -1);
    press(2);
    expect(container().getAttribute('data-channel')).toBe('border');
    expect(accents()).toEqual(['border', 'border', 'none', 'none', 'border', 'none']);
    expect(accents()).not.toContain('background');
  });

  it('R18 the nearest three follow the orbit while the button is held', () => {
    const { accents, press, look } = setup();
    press(2);
    look(0, 0, -1);
    expect(accents()[0]).toBe('border');
    look(0, 0, 1);
    expect(accents()[2]).toBe('border');
    expect(accents()[0]).toBe('none');
  });

  it('R18 the border channel stays for a moment after the release and then the background channel returns', () => {
    const { store, accents, container, press, release, look } = setup();
    act(() => store.getState().setActiveLayers([false, true, false, false, false, false]));
    look(0, 0, -1);
    press(2);
    release(2);
    act(() => void vi.advanceTimersByTime(599));
    expect(container().getAttribute('data-channel')).toBe('border');
    act(() => void vi.advanceTimersByTime(1));
    expect(container().getAttribute('data-channel')).toBe('background');
    expect(accents()).toEqual(['none', 'background', 'none', 'none', 'none', 'none']);
  });

  it('R18 a new right press within the hold keeps the border channel', () => {
    const { container, press, release } = setup();
    press(2);
    release(2);
    act(() => void vi.advanceTimersByTime(400));
    press(2);
    act(() => void vi.advanceTimersByTime(1000));
    expect(container().getAttribute('data-channel')).toBe('border'); // still held
    release(2);
    act(() => void vi.advanceTimersByTime(600));
    expect(container().getAttribute('data-channel')).toBe('background');
  });

  it('R18 the left and middle buttons, and a release of another button, do not orbit', () => {
    const { container, press, release } = setup();
    press(0);
    press(1);
    expect(container().getAttribute('data-channel')).toBe('background');
    press(2);
    release(0); // the left button going up does not end the orbit
    act(() => void vi.advanceTimersByTime(5000));
    expect(container().getAttribute('data-channel')).toBe('border');
  });

  it('R18 a cancelled pointer ends the orbit like a release', () => {
    const { container, press } = setup();
    press(2);
    act(() => void window.dispatchEvent(new MouseEvent('pointercancel', { button: 2 })));
    act(() => void vi.advanceTimersByTime(600));
    expect(container().getAttribute('data-channel')).toBe('background');
  });

  it('R18 a cancelled pointer reported with no button (-1) ends the orbit too', () => {
    const { container, press } = setup();
    press(2);
    act(() => void window.dispatchEvent(new MouseEvent('pointercancel', { button: -1 })));
    act(() => void vi.advanceTimersByTime(600));
    expect(container().getAttribute('data-channel')).toBe('background');
  });

  it('R18 losing the window focus while the right button is held ends the orbit', () => {
    const { container, press } = setup();
    press(2);
    act(() => void window.dispatchEvent(new Event('blur')));
    act(() => void vi.advanceTimersByTime(600));
    expect(container().getAttribute('data-channel')).toBe('background');
  });

  it('R18 it holds no listener or timer after it unmounts', () => {
    const { handle, press, release, unmount } = setup();
    expect(handle.cameraListenerCount()).toBe(1);
    press(2);
    release(2);
    unmount();
    expect(handle.cameraListenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

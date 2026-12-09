// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { LayerBadges } from '../../../../src/projection/mode/ui/LayerBadges';
import { describeTooltipOf } from '../../../support/tooltipDescription';
import { createFakeProjectionSession } from '../fakeProjectionSession';
import { createFakeViewportHandle } from '../fakeViewportHandle';

afterEach(cleanup);

const CORE = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];

function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(initial);
  const handle = createFakeViewportHandle();
  const view = render(<LayerBadges session={session} store={store} handle={handle} viewDirections={CORE} />);
  const badge = (n: number): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${n}\\b`) });
  const near = (): number[] => [1, 2, 3, 4, 5, 6].filter((n) => badge(n).getAttribute('data-near') === 'true');
  const look = (x: number, y: number, z: number): void => void act(() => handle.deliverCameraDirection(new Vector3(x, y, z).normalize()));
  return { ...view, store, session, handle, badge, near, look };
}

describe('LayerBadges with a layer that has no image (custom R22)', () => {
  it('custom R22 its badge is disabled and says why; the others stay usable', () => {
    const { badge } = setup({ enabledLayers: [true, true, false, true, true, true] });
    expect((badge(3) as HTMLButtonElement).disabled).toBe(true);
    expect(describeTooltipOf(badge(3))).toMatch(/^3 .+\. No image for this view$/);
    expect((badge(1) as HTMLButtonElement).disabled).toBe(false);
  });

  it('custom R22 a layer without an image is never outlined, even when its camera is the nearest', () => {
    const { near, look } = setup({ enabledLayers: [true, true, false, true, true, true] });
    look(0, 0, 1); // looks along the camera of layer 3
    expect(near()).not.toContain(3);
    expect(near()).toHaveLength(3);
  });
});

describe('LayerBadges', () => {
  it('custom-cameras R24 a badge is named by its camera in the set, also when the unused slots share a name', () => {
    const names = ['Camera 1', 'Camera 2', 'Unused', 'Unused', 'Unused', 'Unused'];
    render(<LayerBadges session={createFakeProjectionSession({ enabledLayers: [true, true, false, false, false, false] })} store={createModeStore()} handle={createFakeViewportHandle()} viewDirections={CORE} names={names} />);
    expect(screen.getAllByRole('button').map((badge) => badge.getAttribute('aria-label'))).toEqual(['1 Camera 1', '2 Camera 2', '3 Unused', '4 Unused', '5 Unused', '6 Unused']);
  });

  it('R19 shows badges 1 to 6 and marks the active layers', () => {
    const { store, badge } = setup();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
    act(() => store.getState().setActiveLayers([true, false, false, true, false, false]));
    expect(badge(1).getAttribute('aria-pressed')).toBe('true');
    expect(badge(2).getAttribute('aria-pressed')).toBe('false');
    expect(badge(4).getAttribute('aria-pressed')).toBe('true');
  });

  it('R19 one badge click flips that layer in the store and the session at once and asks for one flash of it', () => {
    const { store, session, badge } = setup();
    fireEvent.click(badge(3));
    expect(store.getState().activeLayers[2]).toBe(true); // no waiting
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[2, true]]);
    expect(store.getState().flashRequest).toEqual({ layer: 2, id: 1 });
    fireEvent.click(badge(3));
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(store.getState().flashRequest).toEqual({ layer: 2, id: 2 });
  });

  it('R18 no badge is outlined until the viewport reports a camera direction, then the three nearest cameras are, following the camera', () => {
    const { near, look } = setup();
    expect(near()).toEqual([]);
    look(-1, -1, -1);
    expect(near()).toEqual([1, 2, 5]); // Front, Right, Top
    look(0, 0, 1);
    expect(near()).toContain(3);
    expect(near()).toHaveLength(3);
  });

  it('R18 the active fill and the proximity outline are independent: a badge can show both, either or neither', () => {
    const { store, badge, near, look } = setup();
    act(() => store.getState().setActiveLayers([true, false, false, false, false, true]));
    look(-1, -1, -1); // near: 1, 2, 5
    expect(badge(1).getAttribute('aria-pressed')).toBe('true');
    expect(badge(1).getAttribute('data-near')).toBe('true'); // both
    expect(badge(6).getAttribute('aria-pressed')).toBe('true');
    expect(badge(6).getAttribute('data-near')).toBeNull(); // fill only
    expect(badge(2).getAttribute('aria-pressed')).toBe('false');
    expect(badge(2).getAttribute('data-near')).toBe('true'); // outline only
    expect(badge(3).getAttribute('aria-pressed')).toBe('false');
    expect(badge(3).getAttribute('data-near')).toBeNull(); // neither
    expect(near()).toEqual([1, 2, 5]);
  });

  it('R18 clicking a badge does not change which badges are outlined', () => {
    const { badge, near, look } = setup();
    look(-1, -1, -1);
    fireEvent.click(badge(4));
    expect(near()).toEqual([1, 2, 5]);
  });

  it('R18 the badges stop listening to the camera when they go away', () => {
    const { handle, unmount } = setup();
    expect(handle.cameraListenerCount()).toBe(1);
    unmount();
    expect(handle.cameraListenerCount()).toBe(0);
  });

  it('R19 each badge is named by the layer it stands for', () => {
    setup();
    expect(screen.getByRole('button', { name: '1 Front' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '6 Bottom' })).toBeTruthy();
  });

  it('R28 badges do nothing while the engine is not ready', () => {
    const { store, session, badge } = setup({ phase: 'rebuilding' });
    expect((badge(1) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(badge(1));
    expect(store.getState().activeLayers[0]).toBe(false);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect((badge(1) as HTMLButtonElement).disabled).toBe(false);
  });

  it('R19 the disabled prop turns the badges off too', () => {
    const store = createModeStore();
    render(<LayerBadges session={createFakeProjectionSession()} store={store} handle={createFakeViewportHandle()} viewDirections={CORE} disabled />);
    expect((screen.getByRole('button', { name: '1 Front' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

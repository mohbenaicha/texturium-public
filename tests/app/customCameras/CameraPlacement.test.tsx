// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraPlacement, type CameraPlacementProps } from '../../../src/app/customCameras/CameraPlacement';
import { createCameraRig, type Projection } from '../../../src/viewport/cameraRig';

afterEach(cleanup);

const BOUNDS = { center: new Vector3(), radius: 1 };

function setup(start: Projection = 'perspective', patch: Partial<Pick<CameraPlacementProps, 'refuse' | 'room' | 'picture'>> = {}) {
  const rig = createCameraRig(1.6);
  rig.placeCamera(new Vector3(1, 0, 0), 5);
  rig.setProjection(start);
  const setProjection = vi.fn((next: Projection) => void rig.setProjection(next));
  const canvasElement = { clientWidth: 800, clientHeight: 500 } as HTMLCanvasElement;
  const onDone = vi.fn();
  const view = render(<CameraPlacement viewport={{ cameraRig: rig, setProjection, handle: { canvasElement } }} bounds={BOUNDS} refuse={() => null} room={6} onDone={onDone} {...patch} />);
  return { rig, setProjection, onDone, ...view };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const add = () => fireEvent.click(button('Add'));
const confirm = () => fireEvent.click(button('Confirm'));
const taken = () => screen.queryAllByRole('listitem');
const tap = (key: string, target: Element = document.body) => {
  fireEvent.keyDown(target, { key });
  fireEvent.keyUp(target, { key });
};
const handed = (onDone: ReturnType<typeof vi.fn>) => onDone.mock.calls[0]![0] as { azimuthDeg: number }[];

describe('CameraPlacement', () => {
  it('custom-cameras R17 turns the viewport orthographic and shows the guide', () => {
    const h = setup();
    expect(h.rig.projection).toBe('orthographic');
    expect(screen.getByTestId('camera-guide').style.width).toBe('70cqmin');
  });

  it.each(['perspective', 'orthographic'] as const)('custom-cameras R17 restores a %s viewport when it is taken down', (start) => {
    const h = setup(start);
    h.unmount();
    expect(h.rig.projection).toBe(start);
  });

  it('custom-cameras R28 the hint line sits under the bar and the bar no longer names the keys', () => {
    setup();
    const region = screen.getByRole('region', { name: 'Camera placement' });
    expect(region.textContent).toContain('Adjust the angle, then press A to add it to the list. Enter confirms and adds them all to the setup; Esc cancels and discards them.');
    expect(region.textContent).not.toContain('Enter to confirm');
    expect(region.querySelector('.camera-placement__bar')!.textContent).not.toContain('Adjust the angle');
  });

  it('custom-cameras R28 R18 Add collects the camera the guide shows and placement stays', () => {
    const h = setup();
    expect(button('Confirm').disabled).toBe(true);
    add();
    add();
    expect(taken()).toHaveLength(2);
    expect(h.onDone).not.toHaveBeenCalled();
    confirm();
    expect(handed(h.onDone)).toHaveLength(2);
    expect(handed(h.onDone)[0]!.azimuthDeg).toBeCloseTo(90);
  });

  it('custom-cameras R28 each taken snapshot has a Remove mark', () => {
    const h = setup();
    add();
    add();
    fireEvent.click(button('Remove snapshot 1'));
    expect(taken()).toHaveLength(1);
    confirm();
    expect(handed(h.onDone)).toHaveLength(1);
  });

  it('custom-cameras R28 shows each taken snapshot\'s picture once it is drawn', async () => {
    const picture = vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/png' }), trim: { x: 0, y: 0, w: 1, h: 1 } }));
    setup('perspective', { picture });
    await act(async () => add());
    expect(picture).toHaveBeenCalledTimes(1);
    expect(taken()[0]!.querySelector('.setup-thumb')).not.toBeNull();
  });

  it('custom-cameras R28 Cancel discards everything', () => {
    const h = setup();
    add();
    fireEvent.click(button('Cancel'));
    expect(h.onDone).toHaveBeenCalledWith([]);
  });

  it('custom-cameras R28 at the room left Add is off and the bar says why', () => {
    setup('perspective', { room: 2 });
    add();
    add();
    expect(button('Add').disabled).toBe(true);
    expect(screen.getByText('Six cameras at most')).toBeTruthy();
    tap('a');
    expect(taken()).toHaveLength(2);
  });

  it('custom-cameras R28 A adds, Enter confirms them all', () => {
    const h = setup();
    tap('Enter');
    expect(h.onDone).not.toHaveBeenCalled(); // Confirm is off
    tap('a');
    tap('A');
    expect(taken()).toHaveLength(2);
    tap('Enter', button('Add')); // the focus stays on Add after a click
    expect(h.onDone).toHaveBeenCalledTimes(1);
    expect(h.onDone.mock.calls[0]![0]).toHaveLength(2);
  });

  it('custom-cameras R28 Escape cancels', () => {
    const h = setup();
    tap('a');
    tap('Escape');
    expect(h.onDone).toHaveBeenCalledWith([]);
  });

  it('custom-cameras R28 Enter on a focused Cancel cancels', () => {
    const h = setup();
    add();
    const cancel = button('Cancel');
    cancel.focus();
    tap('Enter', cancel);
    expect(h.onDone).toHaveBeenCalledTimes(1);
    expect(h.onDone).toHaveBeenCalledWith([]);
  });

  it('custom-cameras R28 A is left alone with a modifier or in a text field', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    fireEvent.keyUp(document.body, { key: 'a', ctrlKey: true });
    const field = document.body.appendChild(document.createElement('input'));
    tap('a', field);
    field.remove();
    expect(taken()).toHaveLength(0);
  });

  it.each(['a', 'Escape'])('custom-cameras R17 R28 %s acts when released, once however long it is held', (key) => {
    const h = setup();
    const acted = () => (key === 'a' ? taken().length : h.onDone.mock.calls.length);
    fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key, repeat: true });
    expect(acted()).toBe(0);
    fireEvent.keyUp(document.body, { key });
    fireEvent.keyUp(document.body, { key });
    expect(acted()).toBe(1);
  });

  it('custom-cameras R17 a press that began before placement does nothing', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'a', repeat: true });
    fireEvent.keyUp(document.body, { key: 'a' });
    expect(taken()).toHaveLength(0);
  });

  it('custom-cameras R17 leaves the pointer to the viewport, except on the bar', () => {
    const css = readFileSync('src/app/customCameras/CameraPlacement.css', 'utf8');
    expect(css).toMatch(/\.camera-placement\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.camera-placement__bar\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).not.toMatch(/\.camera-placement__guide\s*\{[^}]*pointer-events:\s*auto/);
  });

  it('custom-cameras R17 Enter and Escape reach nothing else while placing', () => {
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    const h = setup();
    expect(fireEvent.keyDown(document.body, { key: 'Enter' })).toBe(false); // its default (a focused button) is stopped too
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(heard).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(document.body, { key: 'a' })).toBe(false); // R28: a placement key too
    expect(heard).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'b' });
    expect(heard).toHaveBeenCalledTimes(1);
    h.unmount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(heard).toHaveBeenCalledTimes(2);
    document.removeEventListener('keydown', heard);
  });

  it('custom-cameras R17 R28 after a switch to perspective, Add switches back and adds nothing', () => {
    const h = setup();
    h.rig.setProjection('perspective');
    add();
    expect(h.rig.projection).toBe('orthographic');
    expect(taken()).toHaveLength(0);
  });

  it('custom-cameras R25 R28 a guide through which no part of the model is seen adds nothing and the bar says why', () => {
    const refuse = vi.fn<CameraPlacementProps['refuse']>().mockReturnValueOnce('The square shows no part of the model.').mockReturnValue(null);
    setup('perspective', { refuse });
    add();
    expect(taken()).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toBe('The square shows no part of the model.');
    add();
    expect(taken()).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

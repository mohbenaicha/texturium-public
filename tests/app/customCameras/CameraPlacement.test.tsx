// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraPlacement, type CameraPlacementProps } from '../../../src/app/customCameras/CameraPlacement';
import { createCameraRig, type Projection } from '../../../src/viewport/cameraRig';

afterEach(cleanup);

const BOUNDS = { center: new Vector3(), radius: 1 };

function setup(start: Projection = 'perspective', refuse: CameraPlacementProps['refuse'] = () => null) {
  const rig = createCameraRig(1.6);
  rig.placeCamera(new Vector3(1, 0, 0), 5);
  rig.setProjection(start);
  const setProjection = vi.fn((next: Projection) => void rig.setProjection(next));
  const canvasElement = { clientWidth: 800, clientHeight: 500 } as HTMLCanvasElement;
  const onDone = vi.fn();
  const view = render(<CameraPlacement viewport={{ cameraRig: rig, setProjection, handle: { canvasElement } }} bounds={BOUNDS} refuse={refuse} onDone={onDone} />);
  return { rig, setProjection, onDone, ...view };
}
const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
const tap = (key: string, target: Element = document.body) => {
  fireEvent.keyDown(target, { key });
  fireEvent.keyUp(target, { key });
};

describe('CameraPlacement', () => {
  it('custom-cameras R17 turns the viewport orthographic and shows the guide and the bar', () => {
    const h = setup();
    expect(h.rig.projection).toBe('orthographic');
    expect(screen.getByTestId('camera-guide').style.width).toBe('70cqmin');
    expect(screen.getByRole('region', { name: 'Camera placement' }).textContent).toContain('Enter to confirm, Esc to cancel');
  });

  it.each(['perspective', 'orthographic'] as const)('custom-cameras R17 restores a %s viewport when it is taken down', (start) => {
    const h = setup(start);
    h.unmount();
    expect(h.rig.projection).toBe(start);
  });

  it('custom-cameras R17 R18 Confirm and Enter hand over the camera the guide shows', () => {
    const clicked = setup();
    confirm();
    expect(clicked.onDone).toHaveBeenCalledTimes(1);
    expect(clicked.onDone.mock.calls[0]![0].azimuthDeg).toBeCloseTo(90);
    cleanup();
    const keyed = setup();
    tap('Enter');
    expect(keyed.onDone.mock.calls[0]![0].azimuthDeg).toBeCloseTo(90);
  });

  it('custom-cameras R17 Cancel and Escape hand over nothing', () => {
    const clicked = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(clicked.onDone).toHaveBeenCalledWith(null);
    cleanup();
    const keyed = setup();
    tap('Escape');
    expect(keyed.onDone).toHaveBeenCalledWith(null);
  });

  it('custom-cameras R17 Enter with the focus on Cancel cancels', () => {
    const h = setup();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    tap('Enter', cancel);
    expect(h.onDone).toHaveBeenCalledTimes(1);
    expect(h.onDone).toHaveBeenCalledWith(null);
  });

  it.each(['Enter', 'Escape'])('custom-cameras R17 %s acts when released, once however long it is held', (key) => {
    const h = setup();
    fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key, repeat: true });
    expect(h.onDone).not.toHaveBeenCalled();
    fireEvent.keyUp(document.body, { key });
    fireEvent.keyUp(document.body, { key });
    expect(h.onDone).toHaveBeenCalledTimes(1);
  });

  it('custom-cameras R17 a press that began before placement does nothing', () => {
    const h = setup();
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
    fireEvent.keyUp(document.body, { key: 'Enter' });
    expect(h.onDone).not.toHaveBeenCalled();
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
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(heard).toHaveBeenCalledTimes(1);
    h.unmount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(heard).toHaveBeenCalledTimes(2);
    document.removeEventListener('keydown', heard);
  });

  it('custom-cameras R17 after a switch to perspective, Confirm switches back and adds nothing', () => {
    const h = setup();
    h.rig.setProjection('perspective');
    confirm();
    expect(h.rig.projection).toBe('orthographic');
    expect(h.onDone).not.toHaveBeenCalled();
  });

  it('custom-cameras R25 a guide through which no part of the model is seen adds nothing and the bar says why', () => {
    const refuse = vi.fn<CameraPlacementProps['refuse']>().mockReturnValueOnce('The square shows no part of the model.').mockReturnValue(null);
    const h = setup('perspective', refuse);
    confirm();
    expect(h.onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('The square shows no part of the model.');
    confirm();
    expect(h.onDone).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomPlanRecord } from '../../../../src/generation';
import { SetupOverlay, type SetupOverlayProps } from '../../../../src/generation/ui/custom/SetupOverlay';
import { camerasIn, chooseOption, planOf, setupOverlay, snapshotButton, SUNBURST } from './setupHarness';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

const camera = (azimuthDeg: number) => ({ azimuthDeg, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 });
const customPlan = (count: number, assigned: number[] = [0]): CustomPlanRecord => ({ ...planOf([assigned]), userCameras: Array.from({ length: count }, (_, i) => camera(i * 40)) });
const ports = (patch: Partial<SetupOverlayProps['userViews']> = {}): SetupOverlayProps['userViews'] => ({
  picturesOf: (cameras) => ({ snapshots: cameras.map(() => new Blob(['p'])), trims: cameras.map(() => ({ x: 0, y: 0, w: 1, h: 1 })), problem: null }),
  onShow: vi.fn(),
  onPlace: vi.fn(async () => []),
  onCancelPlace: vi.fn(),
  ...patch,
});

const tab = (name: 'Simple' | 'Custom') => screen.getByRole('tab', { name });
const rowItems = () => within(screen.getByRole('group', { name: 'Snapshots' })).queryAllByRole('figure').map((figure) => figure.querySelector('figcaption')!.textContent);
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const addSnapshot = () => button('Add snapshot');
const press = async (element: HTMLElement) => act(async () => void fireEvent.click(element));

describe('SetupOverlay tabs (custom-cameras R14, R15)', () => {
  it('custom-cameras R14 shows Simple and Custom, opening on Simple for a plan without user cameras', () => {
    setupOverlay();
    expect(tab('Simple').getAttribute('aria-selected')).toBe('true');
    expect(rowItems()).toEqual(['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom']);
    fireEvent.click(tab('Custom'));
    expect(rowItems()).toEqual([]);
    expect(screen.getByRole('group', { name: 'Image 1' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Image 2' })).toBeNull();
  });

  it('custom-cameras R14 opens on Custom when the active plan has user cameras, naming them Camera N', () => {
    setupOverlay({ activePlan: customPlan(2), userViews: ports() });
    expect(tab('Custom').getAttribute('aria-selected')).toBe('true');
    expect(rowItems()).toEqual(['Camera 1', 'Camera 2']);
    expect(camerasIn('Image 1')).toEqual(['Camera 1']);
  });

  it('custom-cameras R14 the auxiliary card shows on both tabs, and on neither without it', () => {
    setupOverlay();
    fireEvent.click(tab('Custom'));
    expect(screen.getByRole('group', { name: /auxiliary/i })).toBeTruthy();
    cleanup();
    setupOverlay({ auxiliary: false });
    fireEvent.click(tab('Custom'));
    expect(screen.queryByRole('group', { name: /auxiliary/i })).toBeNull();
  });

  it('custom-cameras R15 presets are offered on Simple only', () => {
    setupOverlay();
    fireEvent.click(screen.getByRole('combobox', { name: 'Layout preset' }));
    expect(screen.queryAllByRole('option', { name: /images/ }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    cleanup();
    setupOverlay({ activePlan: customPlan(1), userViews: ports(), savedSetups: [{ name: 'Mine', plan: customPlan(1) }] });
    fireEvent.click(screen.getByRole('combobox', { name: 'Layout preset' }));
    expect(screen.queryAllByRole('option', { name: /images/ })).toHaveLength(0);
    expect(screen.getByRole('option', { name: 'Mine' })).toBeTruthy();
  });

  it('custom-cameras R15 loading a setup opens its tab; Confirm takes the plan of the visible tab', async () => {
    const { props } = setupOverlay({ savedSetups: [{ name: 'Mine', plan: customPlan(2) }] });
    chooseOption('Layout preset', 'Mine');
    expect(tab('Custom').getAttribute('aria-selected')).toBe('true');
    expect(rowItems()).toEqual(['Camera 1', 'Camera 2']);
    await press(button('Confirm'));
    expect(props.onConfirm).toHaveBeenCalledWith(customPlan(2));
  });

  it('custom-cameras R15 on Custom with no camera, Confirm and Save are off and say why', () => {
    setupOverlay();
    fireEvent.click(tab('Custom'));
    expect(button('Confirm').disabled).toBe(true);
    expect(screen.getByRole('status', { name: 'Why Confirm is off' }).textContent).toBe('Add a snapshot first.');
    expect(button('Save setup').disabled).toBe(true);
    expect(button('Save setup').getAttribute('aria-description')).toBe('Add a snapshot first.');
    fireEvent.click(tab('Simple'));
    expect(button('Save setup').disabled).toBe(false);
  });
});

describe('SetupOverlay user cameras (custom-cameras R16, R17, R19)', () => {
  it('custom-cameras R16 R4 each camera has a Remove button, which renumbers the others', async () => {
    setupOverlay({ activePlan: customPlan(3, [1, 2]), userViews: ports() });
    await press(button('Remove Camera 1'));
    expect(rowItems()).toEqual(['Camera 1', 'Camera 2']);
    expect(camerasIn('Image 1')).toEqual(['Camera 1', 'Camera 2']);
  });

  it('custom-cameras R16 removing a camera puts down a picked one', async () => {
    setupOverlay({ activePlan: customPlan(3), userViews: ports() });
    fireEvent.click(snapshotButton('Camera 3'));
    expect(snapshotButton('Camera 3').getAttribute('aria-pressed')).toBe('true');
    await press(button('Remove Camera 1'));
    expect(screen.getByRole('group', { name: 'Snapshots' }).querySelector('[aria-pressed="true"]')).toBeNull();
  });

  it('custom-cameras R16 Simple cameras have no Remove button and no Add snapshot', () => {
    setupOverlay();
    expect(screen.queryByRole('button', { name: /^Remove (Front|Right)$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add snapshot' })).toBeNull();
  });

  it('custom-cameras R16 at six cameras Add snapshot is off and says why', () => {
    setupOverlay({ activePlan: customPlan(6), userViews: ports() });
    expect(addSnapshot().disabled).toBe(true);
    expect(screen.getByRole('group', { name: 'Snapshots' }).textContent).toContain('Six cameras at most');
  });

  it('custom-cameras R17 Add snapshot takes the overlay down while the camera is placed, and Confirm only appends it', async () => {
    let place!: (placed: ReturnType<typeof camera>[]) => void;
    const onPlace = vi.fn(() => new Promise<ReturnType<typeof camera>[]>((resolve) => { place = resolve; }));
    const { props } = setupOverlay({ activePlan: customPlan(1), userViews: ports({ onPlace }) });
    await press(addSnapshot());
    expect(screen.queryByTestId('setup-backdrop')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(props.onCancel).not.toHaveBeenCalled();
    await act(async () => place([camera(90)]));
    expect(rowItems()).toEqual(['Camera 1', 'Camera 2']);
    expect(camerasIn('Image 1')).toEqual(['Camera 1']);
  });

  it('custom-cameras R28 placement is told the room left and every camera it hands over is appended', async () => {
    const onPlace = vi.fn(async () => [camera(90), camera(180)]);
    setupOverlay({ activePlan: customPlan(1), userViews: ports({ onPlace }) });
    await press(addSnapshot());
    expect(onPlace).toHaveBeenCalledWith(5);
    expect(rowItems()).toEqual(['Camera 1', 'Camera 2', 'Camera 3']);
  });

  it('custom R53 Add snapshot comes before the cameras already taken', () => {
    setupOverlay({ activePlan: customPlan(2), userViews: ports() });
    expect(addSnapshot().compareDocumentPosition(snapshotButton('Camera 1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('custom-cameras R17 a cancelled placement leaves both drafts as they were', async () => {
    const simple = planOf([[2]], null, SUNBURST);
    setupOverlay({ activePlan: simple });
    fireEvent.click(tab('Custom'));
    await press(addSnapshot());
    expect(tab('Custom').getAttribute('aria-selected')).toBe('true');
    expect(rowItems()).toEqual([]);
    fireEvent.click(tab('Simple'));
    expect(camerasIn('Image 1')).toEqual(['Back']);
  });

  it('custom-cameras R16 loading a setup puts down a picked item', () => {
    setupOverlay({ savedSetups: [{ name: 'Mine', plan: customPlan(2) }] });
    fireEvent.click(snapshotButton('Right'));
    chooseOption('Layout preset', 'Mine');
    expect(screen.getByRole('group', { name: 'Snapshots' }).querySelector('[aria-pressed="true"]')).toBeNull();
  });

  it('custom-cameras R16 a Camera item is picked up and added to an image', () => {
    setupOverlay({ activePlan: customPlan(2), userViews: ports() });
    fireEvent.click(snapshotButton('Camera 2'));
    fireEvent.click(button('Add Camera 2 to image 1'));
    expect(camerasIn('Image 1')).toEqual(['Camera 1', 'Camera 2']);
  });

  it('custom-cameras R15 Save on Custom saves the visible plan', async () => {
    const { props } = setupOverlay({ activePlan: customPlan(2), userViews: ports() });
    fireEvent.click(button('Save setup'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Mine' } });
    await press(button('Save'));
    expect(props.onSaveSetup).toHaveBeenCalledWith('Mine', customPlan(2));
  });

  it('custom-cameras R17 after placement the focus is on Add snapshot', async () => {
    const onPlace = vi.fn(async () => [camera(90)]);
    setupOverlay({ activePlan: customPlan(1), userViews: ports({ onPlace }) });
    await press(addSnapshot());
    expect(document.activeElement).toBe(addSnapshot());
  });

  it('custom-cameras R17 a cancelled placement returns the focus to Add snapshot too', async () => {
    setupOverlay({ activePlan: customPlan(1), userViews: ports() });
    await press(addSnapshot());
    expect(document.activeElement).toBe(addSnapshot());
  });

  it('custom-cameras R20 an auxiliary preview that arrives after the plan changed is dropped', async () => {
    let finish!: (outcome: { ok: true; value: Blob }) => void;
    const onPreviewAux = vi.fn(() => new Promise<{ ok: true; value: Blob }>((resolve) => { finish = resolve; }));
    setupOverlay({ activePlan: planOf([[0]], SUNBURST, SUNBURST), onPreviewAux });
    fireEvent.click(button('Preview atlas'));
    fireEvent.click(tab('Custom'));
    await act(async () => finish({ ok: true, value: new Blob(['png']) }));
    expect(screen.queryByRole('dialog', { name: 'Atlas preview' })).toBeNull();
    fireEvent.click(tab('Simple'));
    expect(screen.queryByRole('dialog', { name: 'Atlas preview' })).toBeNull();
    expect(button('Preview atlas').getAttribute('aria-busy')).not.toBe('true');
  });

  it('custom-cameras R20 a late auxiliary preview is dropped even when its plan is visible again', async () => {
    let finish!: (outcome: { ok: true; value: Blob }) => void;
    const onPreviewAux = vi.fn(() => new Promise<{ ok: true; value: Blob }>((resolve) => { finish = resolve; }));
    setupOverlay({ activePlan: planOf([[0]], SUNBURST, SUNBURST), onPreviewAux });
    fireEvent.click(button('Preview atlas'));
    fireEvent.click(tab('Custom'));
    fireEvent.click(tab('Simple'));
    await act(async () => finish({ ok: true, value: new Blob(['png']) }));
    expect(screen.queryByRole('dialog', { name: 'Atlas preview' })).toBeNull();
  });

  it('custom-cameras R20 an auxiliary preview that arrives during a placement is dropped', async () => {
    let finish!: (outcome: { ok: true; value: Blob }) => void;
    let place!: (placed: never[]) => void;
    const onPreviewAux = vi.fn(() => new Promise<{ ok: true; value: Blob }>((resolve) => { finish = resolve; }));
    const onPlace = vi.fn(() => new Promise<never[]>((resolve) => { place = resolve; }));
    setupOverlay({ activePlan: { ...customPlan(1), aux: { settings: SUNBURST } }, onPreviewAux, userViews: ports({ onPlace }) });
    fireEvent.click(button('Preview atlas'));
    await press(addSnapshot());
    await act(async () => finish({ ok: true, value: new Blob(['png']) }));
    await act(async () => place([]));
    expect(screen.queryByRole('dialog', { name: 'Atlas preview' })).toBeNull();
  });

  it('custom-cameras R20 an auxiliary preview message goes with the plan it was about', async () => {
    setupOverlay({ activePlan: planOf([[0]], SUNBURST, SUNBURST), onPreviewAux: vi.fn(async () => ({ ok: false as const, error: 'GPU lost' })) });
    await press(button('Preview atlas'));
    expect(screen.getByText('GPU lost')).toBeTruthy();
    fireEvent.click(tab('Custom'));
    expect(screen.queryByText('GPU lost')).toBeNull();
  });

  it('custom-cameras R19 tells the host the cameras of the visible draft, none on Simple', async () => {
    const onShow = vi.fn();
    setupOverlay({ userViews: ports({ onShow }) });
    expect(onShow).toHaveBeenLastCalledWith(null, true); // the harness plan has an auxiliary sheet
    fireEvent.click(tab('Custom'));
    expect(onShow).toHaveBeenLastCalledWith([], false);
    cleanup();
    setupOverlay({ activePlan: customPlan(2), userViews: ports({ onShow }) });
    expect(onShow).toHaveBeenLastCalledWith(customPlan(2).userCameras, false);
  });

  it('custom-cameras R27 tells the host whether the visible draft has auxiliary cameras; a mask run never has', () => {
    const withAux = { ...customPlan(1), aux: { settings: SUNBURST } };
    const onShow = vi.fn();
    setupOverlay({ activePlan: withAux, userViews: ports({ onShow }) });
    expect(onShow).toHaveBeenLastCalledWith(withAux.userCameras, true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include auxiliary cameras' }));
    expect(onShow).toHaveBeenLastCalledWith(withAux.userCameras, false);
    cleanup();
    setupOverlay({ activePlan: withAux, auxiliary: false, userViews: ports({ onShow }) });
    expect(onShow).toHaveBeenLastCalledWith(withAux.userCameras, false);
  });

  it('custom-cameras R19 while the pictures are being rendered the row is busy and the cards draw none', () => {
    const previewsOf = vi.fn(() => []);
    setupOverlay({ activePlan: customPlan(1), previewsOf, userViews: ports({ picturesOf: () => ({ snapshots: null, trims: null, problem: null }) }) });
    expect(screen.getByRole('status', { name: 'Taking snapshots' })).toBeTruthy();
    expect(screen.queryByTestId('sheet-preview')).toBeNull();
  });

  it('custom-cameras R19 when they cannot be rendered the overlay says why, keeps Confirm off and still removes cameras', async () => {
    const picturesOf = () => ({ snapshots: null, trims: null, problem: 'Camera 1 sees none of the model. Move or remove it.' });
    const { props } = setupOverlay({ activePlan: customPlan(1), userViews: ports({ picturesOf }) });
    expect(screen.queryByRole('status', { name: 'Taking snapshots' })).toBeNull();
    expect(button('Confirm').disabled).toBe(true);
    expect(screen.getByRole('status', { name: 'Why Confirm is off' }).textContent).toContain('sees none of the model');
    await press(button('Remove Camera 1'));
    expect(rowItems()).toEqual([]);
    expect(props.onCancel).not.toHaveBeenCalled();
  });

  it('custom-cameras R19 a replaced picture is released', () => {
    let made = 0;
    URL.createObjectURL = vi.fn(() => `blob:${++made}`);
    let blob = new Blob(['old']);
    const picturesOf = () => ({ snapshots: [blob], trims: [{ x: 0, y: 0, w: 1, h: 1 }], problem: null });
    const { props, rerender } = setupOverlay({ activePlan: customPlan(1, []), userViews: ports({ picturesOf }) });
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    const first = within(screen.getByRole('group', { name: 'Snapshots' })).getByRole('figure').querySelector('img')!.getAttribute('src');
    blob = new Blob(['new']);
    rerender(<SetupOverlay {...props} />);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  });

  it('custom-cameras R19 with no camera no pictures are asked for', () => {
    const picturesOf = vi.fn(() => ({ snapshots: null, trims: null, problem: null }));
    setupOverlay({ userViews: ports({ picturesOf }) });
    fireEvent.click(tab('Custom'));
    expect(picturesOf).not.toHaveBeenCalled();
    expect(screen.queryByRole('status', { name: 'Taking snapshots' })).toBeNull();
  });
});

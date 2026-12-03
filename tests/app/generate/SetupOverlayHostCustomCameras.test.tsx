// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupOverlayHost } from '../../../src/app/generate/SetupOverlayHost';
import { generateStore, type CustomPlanRecord, type UserCameraRecord } from '../../../src/generation';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { LoadedModel } from '../../../src/projection/engine';
import { createCameraRig, type Projection } from '../../../src/viewport/cameraRig';
import { REVEAL_SETUP_PLACEMENT } from '../../../src/generation/ui/custom/useSetupDrafts';
import { closeReveal, openReveal } from '../../../src/tutorial';

const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' as const };
const camera: UserCameraRecord = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
const CUSTOM: CustomPlanRecord = { sheets: [{ cameras: [0], settings }], aux: null, userCameras: [camera] };
const pictures = (count: number) => ({ ok: true as const, value: { snapshots: Array.from({ length: count }, (_, i) => new Blob([`${i}`])), measured: { selection: {}, trims: [] } as never } });

type Request = { coreViews?: UserCameraRecord[] };
const okCapture = () => vi.fn(async (_deps: unknown, request: Request) => pictures(request.coreViews?.length ?? 6));
const okChoice = () => vi.fn<(...args: unknown[]) => unknown>(() => ({ ok: true }));

function mount({ capture = okCapture(), chooseViews = okChoice() } = {}) {
  const rig = createCameraRig(1.6);
  rig.placeCamera(new Vector3(1, 0, 0), 5);
  const viewport = { renderer: {}, snapshotLook: () => ({}), cameraRig: rig, setProjection: (next: Projection) => void rig.setProjection(next), handle: { canvasElement: { clientWidth: 800, clientHeight: 500 } } };
  const onClose = vi.fn();
  const view = render(
    <SetupOverlayHost viewport={viewport as never} engineModel={{ bounds: { center: new Vector3(), radius: 1 } } as LoadedModel} onClose={onClose} capture={capture as never} describePreviews={(() => []) as never} waitForPaint={async () => undefined} chooseViews={chooseViews as never} />,
  );
  return { rig, capture, chooseViews, onClose, ...view };
}
const rowNames = () => within(screen.getByRole('group', { name: 'Snapshots' })).queryAllByRole('figure').map((figure) => figure.querySelector('figcaption')!.textContent);
const press = async (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const busy = () => screen.queryByRole('status', { name: 'Taking snapshots' });
const ready = () => waitFor(() => expect(busy()).toBeNull());

beforeEach(() => {
  let count = 0;
  URL.createObjectURL = vi.fn(() => `blob:fake/${++count}`);
  URL.revokeObjectURL = vi.fn();
  generateStore.setState({
    mode: 'custom',
    channel: 'albedo',
    customPlan: CUSTOM,
    customSetups: [],
    notice: null,
    atlasRender: 'grey',
    tileBorder: false,
    catalog: { gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] },
    hasKey: { gemini: true, openai: true, openrouter: false },
    maxTextureSize: 8192,
  });
});
afterEach(cleanup);

describe('SetupOverlayHost placement in the tour (app/tutorial R9)', () => {
  it('TestR9_the_tour_opens_placement_and_leaves_it_without_keeping_a_snapshot', async () => {
    mount();
    await ready();
    await act(async () => void openReveal(REVEAL_SETUP_PLACEMENT));
    expect(screen.getByRole('region', { name: 'Camera placement' })).toBeTruthy();
    await press('Add');
    await act(async () => void closeReveal(REVEAL_SETUP_PLACEMENT));
    expect(screen.queryByRole('region', { name: 'Camera placement' })).toBeNull();
    expect(rowNames()).toEqual(['Camera 1']);
  });
});

describe('SetupOverlayHost user cameras (custom-cameras R17, R19, R20, R25)', () => {
  it('custom-cameras R19 R20 a plan with user cameras has its pictures rendered from them', async () => {
    const h = mount();
    await ready();
    expect(h.capture.mock.calls.map((call) => call[1])).toEqual([{ atlasRender: 'grey', tileBorder: false, coreViews: [camera] }]);
    expect(rowNames()).toEqual(['Camera 1']);
  });

  it('custom-cameras R27 ticking the auxiliary box has the pictures taken with auxiliary views', async () => {
    const h = mount();
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('checkbox', { name: 'Include auxiliary cameras' })));
    await waitFor(() => expect(h.capture).toHaveBeenCalledTimes(2));
    expect(h.capture.mock.calls[1]![1]).toMatchObject({ coreViews: [camera], withAux: true });
  });

  it('custom-cameras R27 a saved plan with auxiliary cameras on is captured once, with them', async () => {
    generateStore.setState({ customPlan: { ...CUSTOM, aux: { settings } } });
    const h = mount();
    await ready();
    await act(async () => undefined);
    expect(h.capture.mock.calls.map((call) => call[1])).toEqual([{ atlasRender: 'grey', tileBorder: false, coreViews: [camera], withAux: true }]);
  });

  it('custom-cameras R27 a failure while adding auxiliary views is said in the notice and the setup stays', async () => {
    const capture = vi.fn(async (_deps: unknown, request: Request & { withAux?: boolean }) => (request.withAux ? { ok: false as const, error: { message: 'Out of memory.' } } : pictures(1)));
    const h = mount({ capture: capture as never });
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('checkbox', { name: 'Include auxiliary cameras' })));
    await waitFor(() => expect(generateStore.getState().notice).toBe('Out of memory.'));
    expect(h.onClose).not.toHaveBeenCalled();
    expect(rowNames()).toEqual(['Camera 1']);
  });

  it('custom-cameras R19 pictures that cannot be rendered keep the overlay open with the reason', async () => {
    const failing = vi.fn(async () => ({ ok: false as const, error: { message: 'Camera 1 sees none of the model. Move or remove it.' } }));
    const h = mount({ capture: failing as never });
    await waitFor(() => expect(screen.getByRole('status', { name: 'Why Confirm is off' }).textContent).toContain('sees none of the model'));
    expect(h.onClose).not.toHaveBeenCalled();
    expect(generateStore.getState().notice).toBeNull();
  });

  it('custom-cameras R17 R28 Add snapshot hands the viewport over; Add then Confirm there appends the camera and renders it', async () => {
    const h = mount();
    await ready();
    await press('Add snapshot');
    expect(screen.getByRole('region', { name: 'Camera placement' })).toBeTruthy();
    expect(screen.queryByTestId('setup-backdrop')).toBeNull();
    expect(h.rig.projection).toBe('orthographic');
    await press('Add');
    await waitFor(() => expect(screen.getByRole('list', { name: 'Snapshots taken' }).querySelector('.setup-thumb')).not.toBeNull()); // R28: its picture is drawn
    await press('Confirm');
    expect(screen.queryByRole('region', { name: 'Camera placement' })).toBeNull();
    expect(h.rig.projection).toBe('perspective');
    await ready();
    expect(rowNames()).toEqual(['Camera 1', 'Camera 2']);
    expect(h.capture.mock.calls.at(-1)![1].coreViews).toHaveLength(2);
    expect(h.chooseViews.mock.calls[0]![2]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0, extraCandidates: false, coreViews: [{ azimuthDeg: expect.closeTo(90) }] });
  });

  it.each([
    ['view-empty', 'Camera 1 sees none of the model.', 'The square shows no part of the model.'],
    ['internal', 'Something else.', 'Something else.'],
  ])('custom-cameras R25 a %s refusal keeps placement open and says why', async (code, message, shown) => {
    mount({ chooseViews: vi.fn(() => ({ ok: false, error: { code, message } })) });
    await ready();
    await press('Add snapshot');
    await press('Add');
    expect(within(screen.getByRole('region', { name: 'Camera placement' })).getByRole('status').textContent).toBe(shown);
  });

  it('custom-cameras R25 a selection that throws is shown as the reason', async () => {
    mount({
      chooseViews: vi.fn((): unknown => {
        throw new Error('WebGL context lost');
      }),
    });
    await ready();
    await press('Add snapshot');
    await press('Add');
    expect(screen.getByRole('region', { name: 'Camera placement' }).textContent).toContain('WebGL context lost');
  });

  it('custom-cameras R17 closing the setup while placing restores the projection', async () => {
    const h = mount();
    await ready();
    await press('Add snapshot');
    h.unmount();
    expect(h.rig.projection).toBe('perspective');
  });
});

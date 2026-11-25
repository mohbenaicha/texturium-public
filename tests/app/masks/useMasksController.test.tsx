// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type MaskRow } from '../../../src/materialMasks';
import type { MasksControllerPorts } from '../../../src/app/masks/MasksController';
import { useMasksController } from '../../../src/app/masks/useMasksController';
import type { ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';

const { fakePorts } = vi.hoisted(() => ({ fakePorts: { current: null as unknown as MasksControllerPorts } }));
vi.mock('../../../src/app/masks/createMasksPorts', () => ({ createMasksPorts: () => fakePorts.current }));

const TABLE = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]] });
const SIZE = 4;
const row = (label: number): MaskRow => ({ label, name: `part ${label}`, description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic', material: 'Steel', rough: 0.3, metal: 1, height: 0 });
const RECORD: ProjectMasksRecord = {
  setId: 'set-1', albedoPictureId: 'albedo-1', size: SIZE, labelsBlobKey: 'masks/a.png', roughPictureId: null, metalPictureId: null, createdAt: 1, componentIds: [],
  core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [row(0), row(1)] },
};
const MATERIALS = [{ index: 0, name: 'M0' }];
const picture = (id: string) => ({ id, blobKey: `pictures/${id}.png`, width: 4, height: 4 });
const projectOf = (albedoId: string, masks: ProjectMasksRecord | null = RECORD) =>
  ({ masks: masks ?? undefined, pictures: [picture('albedo-1'), picture('albedo-2')], slots: [{ channel: 'albedo', materialIndex: 0, materialName: 'M0', pictureId: albedoId }] }) as never;

function makeStore(opacity = 0.5) {
  return { loadAppSettings: vi.fn(async () => ({ maskOverlayOpacity: opacity })), saveAppSettings: vi.fn(async () => ({ ok: true })), readBlob: vi.fn(async () => new Blob(['x'])) };
}

function setup(project: unknown, opacity?: number) {
  const store = makeStore(opacity);
  const viewport = { setMaskOverlay: vi.fn(), setMaterialPicture: vi.fn() };
  fakePorts.current = {
    store: store as never,
    projectId: 'p',
    materials: () => [],
    newId: () => 'id',
    now: () => 1,
    loadTable: async () => TABLE,
    matchNow: async () => null,
    bake: vi.fn() as never,
    encodeGrey: async () => new Blob(['g']),
    decodeLabels: async () => new Uint8Array(SIZE * SIZE).fill(1),
    loadGrey: async () => null,
  };
  const view = renderHook((props: { project: unknown }) => useMasksController({ store: store as never, projectId: 'p', viewport: viewport as never, project: props.project as never, materials: MATERIALS }), { initialProps: { project } });
  return { store, viewport, view };
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useMasksController (mask-mode R13, R17-R20)', () => {
  it('mask-mode R13 the record is read once the project is shown, and not before', async () => {
    const { view, store } = setup(null);
    expect(view.result.current.state).toBeNull();
    expect(store.readBlob).not.toHaveBeenCalled();
    view.rerender({ project: projectOf('albedo-1') });
    await waitFor(() => expect(view.result.current.state).not.toBeNull());
    expect(store.readBlob).toHaveBeenCalledTimes(1);
    view.rerender({ project: projectOf('albedo-1') });
    expect(store.readBlob).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R26 masks the store removed (new UVs or a replaced model) are dropped from the controller, so the next Bake masks starts fresh', async () => {
    const { view } = setup(projectOf('albedo-1'));
    await waitFor(() => expect(view.result.current.state).not.toBeNull());
    view.rerender({ project: projectOf('albedo-1', null) }); // the store deleted the record: its labels were made for the old UVs
    await waitFor(() => expect(view.result.current.state).toBeNull());
  });

  it('mask-mode R26 a project that never had masks keeps a controller with none, and a record the controller made itself is not dropped when the project is read again', async () => {
    const { view } = setup(projectOf('albedo-1', null));
    await waitFor(() => expect(view.result.current.state).toBeNull());
    view.rerender({ project: projectOf('albedo-1', null) });
    expect(view.result.current.state).toBeNull();
    view.rerender({ project: projectOf('albedo-1') }); // masks appear in the stored project (a bake saved them)
    await waitFor(() => expect(view.result.current.state).toBeNull()); // already loaded: no second load
  });

  it('mask-mode R19 the masks are stale when the albedo in force is not the one they were made from', async () => {
    const same = setup(projectOf('albedo-1'));
    await waitFor(() => expect(same.view.result.current.state).not.toBeNull());
    expect(same.view.result.current.state?.stale).toBe(false);
    cleanup();
    const other = setup(projectOf('albedo-2'));
    await waitFor(() => expect(other.view.result.current.state).not.toBeNull());
    expect(other.view.result.current.state?.stale).toBe(true);
  });

  it('mask-mode R18 R20 the overlay is off at start, follows its switch and the highlighted label, and is taken off when the view goes', async () => {
    const { view, viewport } = setup(projectOf('albedo-1'));
    await waitFor(() => expect(view.result.current.state).not.toBeNull());
    const last = () => viewport.setMaskOverlay.mock.calls.at(-1)?.[0] as { on: boolean; highlight: number | null; palette: { hex: string }[]; size: number; opacity: number };
    expect(last().on).toBe(false);
    expect(last().size).toBe(SIZE);
    expect(last().palette).toHaveLength(2);
    act(() => view.result.current.setOverlayOn(true));
    expect(last().on).toBe(true);
    act(() => view.result.current.setHighlight(1));
    expect(last().highlight).toBe(1);
    view.unmount();
    expect(viewport.setMaskOverlay).toHaveBeenLastCalledWith(null);
  });

  it('mask-mode R18 the opacity starts from the stored preference and a change is stored once it settles', async () => {
    const { view, store } = setup(projectOf('albedo-1'), 0.8);
    await waitFor(() => expect(view.result.current.opacity).toBe(0.8));
    act(() => view.result.current.setOpacity(0.3));
    act(() => view.result.current.setOpacity(0.35));
    expect(store.saveAppSettings).not.toHaveBeenCalled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
    expect(store.saveAppSettings).toHaveBeenCalledTimes(1);
    expect(store.saveAppSettings).toHaveBeenCalledWith({ maskOverlayOpacity: 0.35 });
  });

  it('mask-mode R20 an opacity change hands the overlay the same palette and labels, so the viewport updates uniforms and does not rebuild', async () => {
    const { view, viewport } = setup(projectOf('albedo-1'));
    await waitFor(() => expect(view.result.current.state).not.toBeNull());
    const last = () => viewport.setMaskOverlay.mock.calls.at(-1)?.[0] as { palette: { hex: string }[]; labels: Uint8Array; opacity: number };
    const before = last();
    act(() => view.result.current.setOpacity(0.2));
    act(() => view.result.current.setOpacity(0.25));
    act(() => view.result.current.setHighlight(1));
    act(() => view.result.current.setOverlayOn(true));
    const after = last();
    expect(after.opacity).toBe(0.25);
    expect(after.palette).toBe(before.palette);
    expect(after.labels).toBe(before.labels);
  });

  it('mask-mode R20 a project with no masks sets no overlay', async () => {
    const { view, viewport } = setup(projectOf('albedo-1', null));
    await waitFor(() => expect(viewport.setMaskOverlay).toHaveBeenCalled());
    expect(viewport.setMaskOverlay).toHaveBeenLastCalledWith(null);
    expect(view.result.current.state).toBeNull();
  });
});

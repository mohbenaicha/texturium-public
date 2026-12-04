// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectView } from '../../src/app/ProjectView';
import { shellStore } from '../../src/app/shellStore';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { describeTooltipOf } from '../support/tooltipDescription';

// ProjectView only wires hooks and panels together, so the hooks and the heavy panels are stubs. Each stub records the arguments
// it got and renders what it was handed, so the tests check what ProjectView passes where; the top bar, status bar, left tabs and
// shell are the real ones.
const wiring = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const setMode = vi.fn();
  const generateStore = {
    setMode,
    state: { status: 'idle', unwrap: { status: 'idle' }, setMode },
    getState: () => generateStore.state,
    getInitialState: () => generateStore.state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    replace: (state: { status: string; unwrap: { status: string; fraction?: number } }) => {
      generateStore.state = { ...state, setMode };
      listeners.forEach((listener) => listener());
    },
  };
  return {
    generateStore,
    viewport: { setShadingMode: vi.fn(), resetView: vi.fn(), modelAsset: vi.fn(() => undefined) },
    engineModel: { id: 'engine-model' } as { id: string } | null,
    reloadModel: vi.fn(),
    refreshProject: vi.fn(async () => undefined),
    materials: [{ index: 0, name: 'Body' }],
    unreadable: new Set<string>(['bad-picture']),
    modelDownload: { start: vi.fn(async () => undefined), downloading: false, message: null as string | null, disabledReason: null as string | null },
    downloadArgs: undefined as Record<string, unknown> | undefined,
    appliedArgs: undefined as Record<string, unknown> | undefined,
    sweepArgs: undefined as Record<string, unknown> | undefined,
    layerViews: { layers: [{ id: 'layer-0' }] },
    session: { id: 'session' },
    project: null as null | { name: string; mesh: { triangleCount: number; vertexCount: number; uvSource: 'file' | 'generated' | 'none' } },
    loading: false,
    modelError: null as string | null,
    lock: 'held' as string,
    storage: { warn: false, full: false, estimate: { usedBytes: 1 } as unknown, check: vi.fn(async () => undefined), reportFull: vi.fn() },
    host: {} as Record<string, unknown>,
    generate: {} as Record<string, unknown>,
    exportState: { exporting: false, error: null as string | null },
    exportStart: vi.fn(async () => undefined),
    bakeUpscale: { prepareBake: vi.fn(async () => null), chooseUpscale: vi.fn() },
    exportProjectArg: undefined as unknown,
    leave: { showProjectList: vi.fn(async () => undefined), showSettings: vi.fn(async () => undefined), leavingForList: false },
    normal: { panelOpen: false, flush: vi.fn(async () => undefined) },
    normalArgs: undefined as Record<string, unknown> | undefined,
    engineArgs: undefined as Record<string, unknown> | undefined,
    hostArgs: undefined as Record<string, unknown> | undefined,
    generateArgs: undefined as Record<string, unknown> | undefined,
    leaveArgs: undefined as Record<string, unknown> | undefined,
    rememberOpenProject: vi.fn(async () => undefined),
    thumbnailCalls: [] as { projectId: string; options: { viewport: unknown; store: unknown; shouldSave: () => boolean }; finish: () => void }[],
  };
});

vi.mock('../../src/generation', () => ({
  generateStore: wiring.generateStore,
  GeneratePanel: (props: { marker?: string; projectId: string; onSetUpCustom?: () => void; setupLocked?: boolean; onUpscaleChange?: (choice: '2x') => void }) => (
    <>
      <div data-testid="generate-panel" data-project-id={props.projectId} data-setup-locked={String(props.setupLocked === true)}>{props.marker}</div>
      <button onClick={() => props.onUpscaleChange?.('2x')}>choose 2x</button>
      {props.onSetUpCustom && <button onClick={props.onSetUpCustom}>open custom setup</button>}
    </>
  ),
}));
vi.mock('../../src/app/host/useBakeUpscale', () => ({ useBakeUpscale: () => ({ ...wiring.bakeUpscale, dialog: <div data-testid="upscale-dialog" /> }) }));
vi.mock('../../src/app/generate/SetupOverlayHost',() => ({ SetupOverlayHost: () => <div data-testid="setup-overlay" /> }));
vi.mock('../../src/projection/engine', () => ({ checkUvOverlap: vi.fn(), loadModel: vi.fn() }));
vi.mock('../../src/projection/mode', () => ({
  ProjectionModeView: (props: { prepareBake?: () => Promise<unknown>; session: unknown;viewport: unknown; layers: unknown; bakeSizePx: number; inputLocked: boolean; confirmBake?: () => Promise<boolean>; onEdited: () => void; onExit: () => Promise<void>; onBake: (result: unknown) => Promise<void>; onError: (message: string) => void }) => (
    <div data-testid="mode-view">
      {`bake=${props.bakeSizePx} locked=${String(props.inputLocked)} session=${String(props.session === wiring.session)} viewport=${String(props.viewport === wiring.viewport)} layers=${String(props.layers === wiring.layerViews.layers)}`}
      <span data-testid="mode-confirm">{String(props.confirmBake !== undefined)}</span>
      <button onClick={() => void props.prepareBake?.()}>mode prepare</button>
      <button onClick={props.onEdited}>mode edited</button>
      <button onClick={() => void props.onExit()}>mode exit</button>
      <button onClick={() => void props.onBake({ baked: true })}>mode bake</button>
      <button onClick={() => props.onError('mode failed')}>mode error</button>
    </div>
  ),
  ProjectionsTab: (props: { session: unknown; layers: unknown }) => <div data-testid="projections-tab">{`session=${String(props.session === wiring.session)} layers=${String(props.layers === wiring.layerViews.layers)}`}</div>,
}));
vi.mock('../../src/projects/ui/QuotaWarning', () => ({
  QuotaWarning: (props: { full: boolean; error: string | null; exporting: boolean; exportDisabledReason: string | null; onExport: () => void }) => (
    <div data-testid="quota-warning">
      {`full=${String(props.full)} error=${props.error ?? 'none'} exporting=${String(props.exporting)} reason=${props.exportDisabledReason ?? 'none'}`}
      <button onClick={props.onExport}>quota export</button>
    </div>
  ),
}));
vi.mock('../../src/viewport', () => ({
  ViewportCanvas: ({ onReady, overlay }: { onReady: (viewport: unknown) => void; overlay: (viewport: unknown) => React.ReactNode }) => {
    useEffect(() => onReady(wiring.viewport), [onReady]);
    return <div data-testid="viewport-canvas">{overlay(wiring.viewport)}</div>;
  },
  ViewportCorner: ({ viewport, children }: { viewport: unknown; children?: React.ReactNode }) => (
    <div data-testid="viewport-corner">
      {String(viewport === wiring.viewport)}
      {children}
    </div>
  ),
  ViewportSettingsPanel: () => <div />,
  ORBIT_SHORTCUTS: { id: 'orbit', entries: [] },
}));
vi.mock('../../src/app/host/describeSetLayers', () => ({ describeSetLayers: () => wiring.layerViews }));
vi.mock('../../src/app/host/useLayerPictures', () => ({ createLayerPictureDeps: () => ({}), useLayerPictures: () => [] }));
vi.mock('../../src/app/host/HostMessage', () => ({
  HostMessage: (props: { failure: unknown; onRetry: () => void; onDiscard: () => void }) => (
    <div data-testid="host-message">
      {props.failure === null ? 'no failure' : 'failure'}
      <button onClick={props.onRetry}>message retry</button>
      <button onClick={props.onDiscard}>message discard</button>
    </div>
  ),
}));
vi.mock('../../src/app/host/SavedSetsList', () => ({
  SavedSetsList: (props: { rows: unknown[]; disabledReason: string | null; enterError: string | null; onEnter: (setId: string) => void }) => (
    <div data-testid="saved-sets">
      {`rows=${props.rows.length} disabled=${props.disabledReason ?? 'none'} error=${props.enterError ?? 'none'}`}
      <button onClick={() => props.onEnter('set-7')}>enter set-7</button>
    </div>
  ),
}));
vi.mock('../../src/app/host/useEngineModel', () => ({ useEngineModel: (args: Record<string, unknown>) => { wiring.engineArgs = args; return { model: wiring.engineModel }; } }));
vi.mock('../../src/app/host/useGenerateWiring', () => ({ useGenerateWiring: (args: Record<string, unknown>) => { wiring.generateArgs = args; return wiring.generate; } }));
vi.mock('../../src/app/host/useProjectionHost', () => ({ useProjectionHost: (args: Record<string, unknown>) => { wiring.hostArgs = args; return wiring.host; } }));
vi.mock('../../src/shell/openProjectMemory', () => ({ rememberOpenProject: wiring.rememberOpenProject }));
vi.mock('../../src/app/saveThumbnailFlow', () => ({
  saveThumbnailFlow: (projectId: string, options: { viewport: unknown; store: unknown; shouldSave: () => boolean }) =>
    new Promise<void>((resolve) => void wiring.thumbnailCalls.push({ projectId, options, finish: resolve })),
}));
vi.mock('../../src/app/textures/TexturesTab', () => ({
  TexturesTab: (props: { projectName: string; project: unknown; materials: unknown; unreadable: ReadonlySet<string>; lockReason: string | null; refresh: () => Promise<void>; onShadingModeChange: (mode: string) => void }) => (
    <div data-testid="textures-tab" data-lock={props.lockReason ?? 'none'}>
      {`name=${props.projectName} project=${props.project === null ? 'none' : 'shown'} materials=${props.materials === wiring.materials} unreadable=${[...props.unreadable].join(',')}`}
      <button onClick={() => void props.refresh()}>refresh pictures</button>
      <button onClick={() => props.onShadingModeChange('albedo')}>show albedo</button>
    </div>
  ),
}));
vi.mock('../../src/app/textures/useAppliedPictures', () => ({ useAppliedPictures: (args: Record<string, unknown>) => { wiring.appliedArgs = args; return { unreadable: wiring.unreadable }; } }));
vi.mock('../../src/app/useModelDownload', () => ({ useModelDownload: (args: Record<string, unknown>) => { wiring.downloadArgs = args; return wiring.modelDownload; } }));
vi.mock('../../src/app/textures/useOrphanPictureSweep', () => ({ useOrphanPictureSweep: (args: Record<string, unknown>) => { wiring.sweepArgs = args; } }));
vi.mock('../../src/app/generate/useOrphanSetFileSweep', () => ({ useOrphanSetFileSweep: () => undefined }));
vi.mock('../../src/app/uv/UvTab', () => ({ UvTab: () => <div data-testid="uv-tab" /> }));
vi.mock('../../src/app/uv/useUvLayout', () => ({ useUvLayout: () => ({}) }));
vi.mock('../../src/app/masks/useMasksController', () => ({
  useMasksController: () => ({ controller: { flush: async () => true, state: () => null, message: () => null, subscribe: () => () => undefined, replace: vi.fn() }, state: null, overlayOn: false, setOverlayOn: vi.fn(), opacity: 0.5, setOpacity: vi.fn(), setHighlight: vi.fn() }),
}));
vi.mock('../../src/app/normal/useNormalReauthor', () => ({
  useNormalReauthor: (args: Record<string, unknown>) => {
    wiring.normalArgs = args;
    return { rows: [], state: {}, preview: null, panelOpen: wiring.normal.panelOpen, openPictureId: null, message: null, enter: vi.fn(), session: { flush: wiring.normal.flush } };
  },
}));
vi.mock('../../src/app/normal/NormalPanel', () => ({ NormalPanel: () => <div data-testid="normal-panel" /> }));
vi.mock('../../src/app/normal/NormalToolbar', () => ({ NormalToolbar: () => <div data-testid="normal-toolbar" /> }));
vi.mock('../../src/app/useLeaveProject', () => ({ useLeaveProject: (args: Record<string, unknown>) => { wiring.leaveArgs = args; return wiring.leave; } }));
vi.mock('../../src/shell/usePanelWidths', () => ({
  usePanelWidths: () => ({ widths: { left: 296, right: 288 }, loaded: true, resize: vi.fn(), commit: vi.fn(), reset: vi.fn(), limits: () => ({ min: 220, max: 560 }) }),
}));
vi.mock('../../src/app/useProjectExport', () => ({ useProjectExport: (_store: unknown, project: unknown) => { wiring.exportProjectArg = project; return { start: wiring.exportStart, ...wiring.exportState }; } }));
vi.mock('../../src/shell/useProjectLock', () => ({ useProjectLock: () => wiring.lock }));
vi.mock('../../src/app/useProjectModel', () => ({ useProjectModel: () => ({ project: wiring.project, loading: wiring.loading, error: wiring.modelError, textures: [], materials: wiring.materials, modelKey: 4, reload: wiring.reloadModel, refreshProject: wiring.refreshProject }) }));
vi.mock('../../src/shell/useStorageWarning', () => ({ useStorageWarning: () => wiring.storage }));
vi.mock('../../src/shell/useViewportSettings', () => ({ useViewportSettings: () => ({ settings: {}, change: vi.fn() }) }));

const PROJECT = { name: 'Elder', mesh: { triangleCount: 1200, vertexCount: 700, uvSource: 'file' as const } };
const IDLE_HOST = { open: null, rows: [], disabledReason: null, enterError: null, enter: vi.fn(), leave: vi.fn(async () => undefined), retry: vi.fn(), discard: vi.fn(), leaveFailure: null, bakeSizePx: null, noteEdited: vi.fn(), reportModeError: vi.fn(), modeError: null };
const OPEN_HOST = { ...IDLE_HOST, open: { set: { id: 'set-1' }, session: wiring.session }, bakeSizePx: 2048 };
const STORE = { name: 'project-store' } as unknown as ProjectStore;
const EXIT_REASON = 'Exit projection mode to export.';
const TASK_REASON = 'Wait for the current task to finish.';

const view = (projectId = 'p1') => <ProjectView store={STORE} projectId={projectId} />;
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;
const runGenerateTask = (status: string, unwrapStatus = 'idle') => wiring.generateStore.replace({ status, unwrap: { status: unwrapStatus } });

beforeEach(() => {
  shellStore.setState(shellStore.getInitialState(), true);
  wiring.project = PROJECT;
  wiring.engineModel = { id: 'engine-model' };
  wiring.loading = false;
  wiring.modelError = null;
  wiring.lock = 'held';
  wiring.storage.warn = false;
  wiring.storage.full = false;
  wiring.host = { ...IDLE_HOST };
  wiring.generate = { ready: true, panel: { marker: 'panel-props' }, settingsFailure: null };
  wiring.exportState = { exporting: false, error: null };
  wiring.modelDownload.downloading = false;
  wiring.modelDownload.message = null;
  wiring.modelDownload.disabledReason = null;
  wiring.downloadArgs = undefined;
  wiring.leave.leavingForList = false;
  wiring.generateStore.replace({ status: 'idle', unwrap: { status: 'idle' } });
  wiring.engineArgs = wiring.hostArgs = wiring.generateArgs = wiring.leaveArgs = wiring.normalArgs = undefined;
  wiring.normal.panelOpen = false;
  wiring.normal.flush.mockReset();
  wiring.normal.flush.mockImplementation(async () => undefined);
  wiring.exportProjectArg = undefined;
  wiring.thumbnailCalls = [];
  for (const fn of [wiring.reloadModel, wiring.storage.check, wiring.storage.reportFull, wiring.exportStart, wiring.rememberOpenProject, wiring.viewport.setShadingMode, wiring.viewport.resetView, wiring.leave.showProjectList, wiring.leave.showSettings, IDLE_HOST.enter, IDLE_HOST.leave, IDLE_HOST.retry, IDLE_HOST.discard, IDLE_HOST.noteEdited, IDLE_HOST.reportModeError]) fn.mockClear();
});
afterEach(cleanup);

describe('ProjectView', () => {
  it('R10 the viewport corner shows the project\'s triangle and vertex counts, and there is no status bar', () => {
    render(view());
    const stats = within(within(screen.getByTestId('viewport-corner')).getByTestId('viewport-stats'));
    expect(stats.getByText('Triangles 1,200')).toBeTruthy();
    expect(stats.getByText('Vertices 700')).toBeTruthy();
    expect(screen.queryByTestId('shell-status')).toBeNull();
    expect(screen.queryByText(/UV:/)).toBeNull();
  });

  it('R10 with no model loaded the viewport shows no counts', () => {
    wiring.project = null;
    render(view());
    expect(screen.queryByTestId('viewport-stats')).toBeNull();
  });

  it('R31 the viewport says "Loading model" while the model is being read, and not otherwise', () => {
    wiring.loading = true;
    const { unmount } = render(view());
    expect(within(within(screen.getByTestId('viewport-canvas')).getByTestId('loading-overlay')).getByText('Loading model')).toBeTruthy();
    unmount();
    wiring.loading = false;
    render(view());
    expect(screen.queryByTestId('loading-overlay')).toBeNull();
  });

  it('R31 the viewport says "Generating UVs" with the unwrap\'s progress while UVs are generated', () => {
    wiring.generateStore.replace({ status: 'idle', unwrap: { status: 'running', fraction: 0.5 } });
    render(view());
    const overlay = within(screen.getByTestId('loading-overlay'));
    expect(overlay.getByText('Generating UVs')).toBeTruthy();
    expect(overlay.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
  });

  it('R9 the right panel holds the Generate panel with the wiring\'s props once it is ready, and not before', () => {
    const { unmount } = render(view());
    expect(within(screen.getByTestId('right-panel')).getByTestId('generate-panel').textContent).toBe('panel-props');
    unmount();
    wiring.generate = { ready: false, panel: {}, settingsFailure: null };
    render(view());
    expect(screen.queryByTestId('generate-panel')).toBeNull();
  });

  it('R8 with no set open the Projections tab lists the saved sets with the host\'s rows, reason and entry error, and Enter goes to the host', () => {
    wiring.host = { ...IDLE_HOST, rows: [{ id: 'a' }, { id: 'b' }], disabledReason: TASK_REASON, enterError: { message: 'Could not open it.' } };
    render(view());
    expect(screen.queryByTestId('saved-sets')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Projections' }));
    expect(screen.getByTestId('saved-sets').textContent).toContain(`rows=2 disabled=${TASK_REASON} error=Could not open it.`);
    fireEvent.click(button('enter set-7'));
    expect(IDLE_HOST.enter).toHaveBeenCalledWith('set-7');
  });

  it('normal-reauthor R3 an open normal panel shows in the Projections tab and a set\'s Enter is off with the panel reason', () => {
    wiring.normal.panelOpen = true;
    render(view());
    fireEvent.click(screen.getByRole('tab', { name: 'Projections' }));
    expect(screen.getByTestId('normal-panel')).toBeTruthy();
    expect(screen.getByTestId('normal-toolbar')).toBeTruthy(); // the controls are over the viewport
    expect(screen.getByTestId('saved-sets').textContent).toContain('disabled=Close the normal panel first.');
  });

  it('normal-reauthor R3 with the panel closed there is no panel and the set keeps the host\'s reason', () => {
    wiring.host = { ...IDLE_HOST, disabledReason: TASK_REASON };
    render(view());
    fireEvent.click(screen.getByRole('tab', { name: 'Projections' }));
    expect(screen.queryByTestId('normal-panel')).toBeNull();
    expect(screen.queryByTestId('normal-toolbar')).toBeNull();
    expect(screen.getByTestId('saved-sets').textContent).toContain(`disabled=${TASK_REASON}`);
  });

  it('normal-reauthor R3 the Generate wiring is told whether the normal panel is open, so Generate and Generate UV go off', () => {
    wiring.normal.panelOpen = true;
    render(view());
    expect(wiring.generateArgs).toMatchObject({ normalPanelOpen: true });
  });

  it('normal-reauthor R2 the normal rows read the shown project, the engine model, the write lock, an open set and a running task', () => {
    wiring.host = { ...OPEN_HOST };
    runGenerateTask('running');
    render(view());
    expect(wiring.normalArgs).toMatchObject({ store: STORE, projectId: 'p1', project: PROJECT, engineModel: wiring.engineModel, canWrite: true, projectionOpen: true, taskRunning: true });
  });

  it('normal-reauthor R2 a set that is being entered or left (host busy) counts as a running task for the normal rows, as it does for the sets\' own Enter', () => {
    wiring.host = { ...IDLE_HOST, busy: true };
    render(view());
    expect(wiring.normalArgs).toMatchObject({ taskRunning: true, projectionOpen: false });
  });

  it('normal-reauthor R13 Export project, Download model, Settings and Projects each save the open normal map first, and wait for it', async () => {
    let finish: () => void = () => undefined;
    wiring.normal.flush.mockImplementation(() => new Promise<undefined>((resolve) => void (finish = () => resolve(undefined))));
    render(view());
    fireEvent.click(button('Download model'));
    await waitFor(() => expect(wiring.normal.flush).toHaveBeenCalledTimes(1));
    expect(wiring.modelDownload.start).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(wiring.modelDownload.start).toHaveBeenCalledTimes(1));
    for (const name of ['Export project', 'Settings', 'Projects']) {
      wiring.normal.flush.mockClear();
      fireEvent.click(button(name));
      await waitFor(() => expect(wiring.normal.flush).toHaveBeenCalledTimes(1));
      finish();
    }
    await waitFor(() => expect(wiring.leave.showProjectList).toHaveBeenCalledTimes(1));
  });

  it('R8 opening a set switches the left panel from Textures to Projections, with the set\'s session and layers', () => {
    const { rerender } = render(view());
    expect(screen.getByTestId('textures-tab')).toBeTruthy();
    wiring.host = OPEN_HOST;
    rerender(view());
    expect(screen.queryByTestId('textures-tab')).toBeNull();
    expect(screen.getByTestId('projections-tab').textContent).toBe('session=true layers=true');
    expect(screen.queryByTestId('saved-sets')).toBeNull();
  });

  it('TestR5_upscale_the_choice_the_step_before_bake_and_its_dialog_are_wired', () => {
    wiring.host = OPEN_HOST;
    render(view());
    fireEvent.click(button('choose 2x'));
    expect(wiring.bakeUpscale.chooseUpscale).toHaveBeenCalledWith('2x');
    fireEvent.click(button('mode prepare'));
    expect(wiring.bakeUpscale.prepareBake).toHaveBeenCalledOnce();
    expect(screen.getByTestId('upscale-dialog')).toBeTruthy();
  });

  it('mask-mode R25 only a mask set that replaces the current masks asks "Replace the current material masks?" before a bake', () => {
    const { rerender } = render(view());
    const open = (set: Record<string, unknown>) => {
      wiring.host = { ...OPEN_HOST, open: { set, session: wiring.session } };
      rerender(view());
      return screen.getByTestId('mode-confirm').textContent;
    };
    expect(open({ id: 'a', kind: 'albedo' })).toBe('false');
    expect(open({ id: 'm', kind: 'mask', maskPlan: {} })).toBe('false'); // a mask set that merges bakes with no question
    expect(open({ id: 'm', kind: 'mask', maskPlan: { replaceCurrent: false } })).toBe('false');
    expect(open({ id: 'm', kind: 'mask', maskPlan: { replaceCurrent: true } })).toBe('true');
    expect(open({ id: 'a', kind: 'albedo', maskPlan: { replaceCurrent: true } })).toBe('false'); // the question belongs to mask sets
  });

  it('R8 the projection tools over the viewport get the session, viewport, layers and bake size, and are not drawn without a bake size', () => {
    wiring.host = { ...OPEN_HOST, bakeSizePx: null };
    const { rerender } = render(view());
    expect(screen.queryByTestId('mode-view')).toBeNull();
    wiring.host = OPEN_HOST;
    rerender(view());
    expect(screen.getByTestId('mode-view').textContent).toContain('bake=2048 locked=false session=true viewport=true layers=true');
  });

  it('mode R29 the projection tools\' edit, exit, bake and error calls go to the host, and input is locked while the project list opens', () => {
    wiring.host = OPEN_HOST;
    wiring.leave.leavingForList = true;
    render(view());
    expect(screen.getByTestId('mode-view').textContent).toContain('locked=true');
    fireEvent.click(button('mode edited'));
    expect(OPEN_HOST.noteEdited).toHaveBeenCalledTimes(1);
    fireEvent.click(button('mode exit'));
    expect(OPEN_HOST.leave).toHaveBeenCalledWith('exit');
    fireEvent.click(button('mode bake'));
    expect(OPEN_HOST.leave).toHaveBeenCalledWith('bake', { baked: true }, undefined);
    fireEvent.click(button('mode error'));
    expect(OPEN_HOST.reportModeError).toHaveBeenCalledWith('mode failed');
  });

  it('mode R34 the host message gets the leave failure, and Retry and Discard go to the host', () => {
    wiring.host = { ...IDLE_HOST, leaveFailure: { code: 'x' } };
    render(view());
    expect(screen.getByTestId('host-message').textContent).toContain('failure');
    fireEvent.click(button('message retry'));
    fireEvent.click(button('message discard'));
    expect(IDLE_HOST.retry).toHaveBeenCalledTimes(1);
    expect(IDLE_HOST.discard).toHaveBeenCalledTimes(1);
  });

  it('generate R28 nothing of a running Generate is drawn over the viewport', () => {
    wiring.generateStore.replace({ status: 'running', unwrap: { status: 'idle' } });
    render(view());
    expect(within(screen.getByTestId('viewport-canvas')).queryByTestId('atlas-preview')).toBeNull();
    expect(screen.queryByTestId('atlas-preview')).toBeNull();
  });

  it('generate R23 the Generate panel is given the open project, and a different one for another project', () => {
    const { rerender } = render(view('p1'));
    expect(screen.getByTestId('generate-panel').getAttribute('data-project-id')).toBe('p1');
    rerender(view('p2'));
    expect(screen.getByTestId('generate-panel').getAttribute('data-project-id')).toBe('p2');
  });

  describe('the custom setup overlay (custom R2)', () => {
    const openSetup = () => fireEvent.click(button('open custom setup'));

    it('custom R2 Custom setup opens the overlay over the viewport', () => {
      render(view());
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
      openSetup();
      expect(within(screen.getByTestId('viewport-canvas')).getByTestId('setup-overlay')).toBeTruthy();
    });

    it('custom R2 the overlay closes when the engine model is lost and does not come back when the model returns', () => {
      const { rerender } = render(view());
      openSetup();
      wiring.engineModel = null;
      rerender(view());
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
      wiring.engineModel = { id: 'engine-model' };
      rerender(view());
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
    });

    it('custom R2 the overlay closes when another project is shown, and stays closed', () => {
      const { rerender } = render(view('p1'));
      openSetup();
      rerender(view('p2'));
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
      rerender(view('p1'));
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
    });

    it('custom R30 while the overlay is open the top bar and the left panel are inert and the Generate panel is told to lock; closing unlocks them', () => {
      const { rerender } = render(view());
      expect(document.querySelector('[inert]')).toBeNull();
      openSetup();
      expect(screen.getByTestId('shell-top').hasAttribute('inert')).toBe(true);
      expect(screen.getByTestId('shell-left').hasAttribute('inert')).toBe(true);
      expect(screen.getByTestId('shell-right').hasAttribute('inert')).toBe(false); // the right panel locks itself, all but Additional settings
      expect(screen.getByTestId('generate-panel').getAttribute('data-setup-locked')).toBe('true');
      wiring.engineModel = null;
      rerender(view());
      expect(screen.getByTestId('shell-top').hasAttribute('inert')).toBe(false);
      expect(screen.getByTestId('shell-left').hasAttribute('inert')).toBe(false);
      expect(screen.getByTestId('generate-panel').getAttribute('data-setup-locked')).toBe('false');
    });

    it('custom R30 an overlay closed by the app, not by Confirm or Cancel, leaves the panel in Standard; one that was never open changes nothing', () => {
      wiring.generateStore.setMode.mockClear();
      const { rerender } = render(view());
      expect(wiring.generateStore.setMode).not.toHaveBeenCalled();
      openSetup();
      wiring.engineModel = null;
      rerender(view());
      expect(wiring.generateStore.setMode).toHaveBeenCalledWith('standard');
    });

    it('custom R1 a run or an opened set closes the overlay', () => {
      const { rerender } = render(view());
      openSetup();
      wiring.generateStore.replace({ status: 'running', unwrap: { status: 'idle' } });
      rerender(view());
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
      wiring.generateStore.replace({ status: 'idle', unwrap: { status: 'idle' } });
      rerender(view());
      expect(screen.queryByTestId('setup-overlay')).toBeNull();
    });
  });

  it('mode R33 a project another tab holds shows the read-only banner and cannot be written; one this tab holds shows none', () => {
    wiring.lock = 'read-only';
    const { unmount } = render(view());
    expect(screen.getByText(/open in another tab/)).toBeTruthy();
    expect(wiring.hostArgs).toMatchObject({ canWrite: false });
    expect(wiring.leaveArgs).toMatchObject({ canSaveThumbnail: false });
    unmount();
    wiring.lock = 'held';
    render(view());
    expect(screen.queryByText(/open in another tab/)).toBeNull();
    expect(wiring.hostArgs).toMatchObject({ canWrite: true });
    expect(wiring.leaveArgs).toMatchObject({ canSaveThumbnail: true });
  });

  it('mode R33 while the lock is still being checked nothing can be written', () => {
    wiring.lock = 'checking';
    render(view());
    expect(wiring.hostArgs).toMatchObject({ canWrite: false });
  });

  it('A1 a loaded project reaches the engine, the host, the Generate wiring and the export, with the viewport and the shared callbacks', () => {
    wiring.host = { ...IDLE_HOST, marker: 'host' };
    render(view('p9'));
    expect(wiring.engineArgs).toMatchObject({ store: STORE, project: PROJECT });
    expect(wiring.hostArgs).toMatchObject({ store: STORE, projectId: 'p9', viewport: wiring.viewport, engineModel: wiring.engineModel, canWrite: true, taskRunning: false, reportFull: wiring.storage.reportFull, materials: wiring.materials });
    expect(wiring.generateArgs).toMatchObject({ store: STORE, projectId: 'p9', viewport: wiring.viewport, engineModel: wiring.engineModel, project: PROJECT, canWrite: true, reloadModel: wiring.reloadModel, reportFull: wiring.storage.reportFull });
    expect(wiring.generateArgs?.['host']).toBe(wiring.host);
    expect(wiring.exportProjectArg).toEqual({ id: 'p9', name: 'Elder' });
    expect(wiring.leaveArgs).toMatchObject({ store: STORE, projectId: 'p9', viewport: wiring.viewport, isSetOpen: false });
  });

  it('A1 a model that failed to load is shown in the right panel and is not handed to the engine, the Generate wiring or the thumbnail', () => {
    wiring.modelError = 'The model could not be read.';
    render(view());
    expect(within(screen.getByTestId('right-panel')).getByRole('alert').textContent).toBe('The model could not be read.');
    expect(wiring.engineArgs?.['project']).toBeNull();
    expect(wiring.generateArgs?.['project']).toBeNull();
    expect(wiring.leaveArgs).toMatchObject({ canSaveThumbnail: false });
    expect(wiring.thumbnailCalls).toHaveLength(0);
  });

  it('A1 the alerts for a failed Generate settings load, a mode error and a failed export are shown in the right panel', () => {
    wiring.generate = { ready: true, panel: {}, settingsFailure: 'Settings were not saved.' };
    wiring.host = { ...IDLE_HOST, modeError: 'The bake failed.' };
    wiring.exportState = { exporting: false, error: 'Export failed.' };
    render(view());
    const alerts = within(screen.getByTestId('right-panel')).getAllByRole('alert').map((alert) => alert.textContent);
    expect(alerts).toEqual(['Export failed.', 'Settings were not saved.', 'The bake failed.']);
  });

  it('textures R15 the Download model button runs the download, which gets the shown project and its materials', async () => {
    render(view('p6'));
    expect(wiring.downloadArgs).toMatchObject({ store: STORE, project: PROJECT, materials: wiring.materials, blockReason: null });
    fireEvent.click(button('Download model'));
    await waitFor(() => expect(wiring.modelDownload.start).toHaveBeenCalledTimes(1)); // mask-mode R14: the masks are saved first
  });

  it('textures R16 Download model is busy while it runs, shows its reason when off, and its failure is an alert in the right panel', () => {
    wiring.modelDownload.downloading = true;
    wiring.modelDownload.disabledReason = 'The model is not shown yet.';
    wiring.modelDownload.message = 'The model uses KTX2 textures.';
    render(view());
    expect(button('Download model').getAttribute('aria-busy')).toBe('true');
    expect(button('Download model').disabled).toBe(true);
    expect(button('Download model').getAttribute('aria-description')).toBe('The model is not shown yet.');
    expect(within(screen.getByTestId('right-panel')).getByRole('alert').textContent).toBe('The model uses KTX2 textures.');
  });

  it('textures R16 a set that is open or a task that runs keeps Download model off with the task reason, and a project held by another tab does not', () => {
    wiring.host = OPEN_HOST;
    const { rerender } = render(view());
    expect(wiring.downloadArgs).toMatchObject({ blockReason: TASK_REASON });
    wiring.host = { ...IDLE_HOST };
    wiring.lock = 'read-only';
    rerender(view());
    expect(wiring.downloadArgs).toMatchObject({ blockReason: null });
    wiring.lock = 'held';
    act(() => runGenerateTask('running'));
    expect(wiring.downloadArgs).toMatchObject({ blockReason: TASK_REASON });
  });

  it('projects R13 the top bar blocks Export while a set is open, says why, and still allows Settings', () => {
    wiring.host = OPEN_HOST;
    render(view());
    expect(button('Export project').disabled).toBe(true);
    expect(button('Settings').disabled).toBe(false);
    expect(describeTooltipOf(button('Export project'))).toContain(EXIT_REASON);
    expect(wiring.leaveArgs).toMatchObject({ isSetOpen: true });
  });

  it.each([
    ['a Generate run', 'running', 'idle'],
    ['an unwrap', 'idle', 'running'],
  ])('projects R13 the top bar blocks Export and Settings while %s runs, and tells the host a task is running', (_name, status, unwrap) => {
    wiring.generateStore.replace({ status, unwrap: { status: unwrap } });
    render(view());
    expect(button('Export project').disabled).toBe(true);
    expect(button('Settings').disabled).toBe(true);
    expect(describeTooltipOf(button('Export project'))).toContain(TASK_REASON);
    expect(describeTooltipOf(button('Settings'))).toContain(TASK_REASON);
    expect(wiring.hostArgs).toMatchObject({ taskRunning: true });
  });

  it('projects R13 with a set open and a task running Export says to exit the mode and Settings says to wait', () => {
    wiring.host = OPEN_HOST;
    runGenerateTask('running');
    render(view());
    expect(describeTooltipOf(button('Export project'))).toContain(EXIT_REASON);
    expect(button('Settings').disabled).toBe(true);
  });

  it('projects R13 the top bar buttons run Export, Settings and Projects', async () => {
    render(view());
    fireEvent.click(button('Export project'));
    fireEvent.click(button('Settings'));
    fireEvent.click(button('Projects'));
    await waitFor(() => {
      expect(wiring.exportStart).toHaveBeenCalledTimes(1);
      expect(wiring.leave.showSettings).toHaveBeenCalledTimes(1);
      expect(wiring.leave.showProjectList).toHaveBeenCalledTimes(1);
    }); // mask-mode R14: each first saves the masks
  });

  it('projects R13 an export in progress shows on the Export button', () => {
    wiring.exportState = { exporting: true, error: null };
    render(view());
    expect(button('Export project').getAttribute('aria-busy')).toBe('true');
  });

  it('projects R13 the storage warning gets the storage state, the export state and the block reason, and its Export button exports', () => {
    wiring.storage.warn = true;
    wiring.storage.full = true;
    wiring.exportState = { exporting: true, error: 'Export failed.' };
    wiring.host = OPEN_HOST;
    render(view());
    expect(screen.getByTestId('quota-warning').textContent).toContain(`full=true error=Export failed. exporting=true reason=${EXIT_REASON}`);
    expect(screen.queryByRole('alert')).toBeNull(); // the warning carries the export error itself
    fireEvent.click(button('quota export'));
    expect(wiring.exportStart).toHaveBeenCalledTimes(1);
  });

  it('projects R5 opening the project remembers it as the last open one', () => {
    render(view('p1'));
    expect(wiring.rememberOpenProject).toHaveBeenCalledWith(STORE, 'p1');
  });

  it('R6 the shading mode chosen in the Materials tab reaches the viewport once it exists', () => {
    render(view());
    expect(wiring.viewport.setShadingMode).toHaveBeenCalledWith('lit');
    fireEvent.click(button('show albedo'));
    expect(wiring.viewport.setShadingMode).toHaveBeenLastCalledWith('albedo');
  });

  it('textures R13 the pictures in force are laid over the shown model: the hook gets the store, the project, its materials, the model key and the viewport', () => {
    render(view('p3'));
    expect(wiring.appliedArgs).toMatchObject({ store: STORE, projectId: 'p3', project: PROJECT, materials: wiring.materials, modelKey: 4, viewport: wiring.viewport });
  });

  it('textures R13 the Materials tab gets the project name, the pictures the model could not show, and a way to read the pictures again', async () => {
    render(view());
    const tab = screen.getByTestId('textures-tab').textContent;
    expect(tab).toContain('name=Elder');
    expect(tab).toContain('unreadable=bad-picture');
    expect(tab).toContain('materials=true');
    fireEvent.click(button('refresh pictures'));
    expect(wiring.refreshProject).toHaveBeenCalledTimes(1);
  });

  it('textures R12 a Bake that stored a picture has the project\'s pictures read again, and no longer reloads the model', async () => {
    render(view());
    (wiring.hostArgs?.['onPicturesChanged'] as () => void)();
    expect(wiring.refreshProject).toHaveBeenCalledTimes(1);
    expect(wiring.reloadModel).not.toHaveBeenCalled();
  });

  it('textures R18 pictures can be changed only in a project this tab holds, with no set open and no task running', () => {
    const { rerender } = render(view());
    const lock = (): string | null => screen.getByTestId('textures-tab').getAttribute('data-lock');
    expect(lock()).toBe('none');
    wiring.lock = 'read-only';
    rerender(view());
    expect(lock()).toBe('This project is open in another tab.');
    wiring.lock = 'held';
    wiring.host = { ...OPEN_HOST };
    rerender(view());
    act(() => shellStore.getState().setLeftTab('textures')); // opening a set switches to Projections; the Materials tab can still be chosen
    expect(lock()).toBe(TASK_REASON);
    wiring.host = { ...IDLE_HOST, busy: true };
    rerender(view());
    expect(lock()).toBe(TASK_REASON);
    wiring.host = { ...IDLE_HOST };
    act(() => runGenerateTask('running'));
    expect(lock()).toBe(TASK_REASON);
  });

  it('textures R17 the leftover picture files are swept only for a shown project this tab can write', () => {
    const { rerender } = render(view('p5'));
    expect(wiring.sweepArgs).toMatchObject({ store: STORE, projectId: 'p5', enabled: true });
    wiring.lock = 'read-only';
    rerender(view('p5'));
    expect(wiring.sweepArgs).toMatchObject({ enabled: false });
    wiring.lock = 'held';
    wiring.modelError = 'The model file for this project is missing.';
    rerender(view('p5'));
    expect(wiring.sweepArgs).toMatchObject({ enabled: false });
  });

  it('projects R3 a loaded, writable project saves a thumbnail for it once the viewport exists, then re-checks the storage', async () => {
    render(view('p1'));
    expect(wiring.thumbnailCalls).toHaveLength(1);
    const [call] = wiring.thumbnailCalls;
    expect(call!.projectId).toBe('p1');
    expect(call!.options).toMatchObject({ viewport: wiring.viewport, store: STORE });
    expect(call!.options.shouldSave()).toBe(true);
    await act(async () => call!.finish());
    expect(wiring.storage.check).toHaveBeenCalledTimes(1);
  });

  it('projects R3 a thumbnail that finishes after the view closed is not saved and does not re-check the storage', async () => {
    const { unmount } = render(view('p1'));
    const [call] = wiring.thumbnailCalls;
    unmount();
    expect(call!.options.shouldSave()).toBe(false);
    await act(async () => call!.finish());
    expect(wiring.storage.check).not.toHaveBeenCalled();
  });

  it('projects R3 a project another tab holds saves no thumbnail', () => {
    wiring.lock = 'read-only';
    render(view());
    expect(wiring.thumbnailCalls).toHaveLength(0);
  });

  it('projects R3 a thumbnail started while writable stops being saved when the lock is lost', () => {
    const { rerender } = render(view());
    const [call] = wiring.thumbnailCalls;
    wiring.lock = 'read-only';
    rerender(view());
    expect(call!.options.shouldSave()).toBe(false);
    expect(wiring.thumbnailCalls).toHaveLength(1);
  });
});

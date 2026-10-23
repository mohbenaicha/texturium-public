// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { ProjectView } from '../../src/app/ProjectView';

// ProjectView only wires hooks and panels together, so the hooks and the heavy panels are stubs that show what they were given.
const wiring = vi.hoisted(() => ({
  viewport: { setShadingMode: vi.fn(), resetView: vi.fn() },
  model: { project: null as null | { name: string; mesh: { triangleCount: number; vertexCount: number; uvSource: 'file' | 'generated' | 'none' } }, error: null as string | null },
  lock: 'held' as string,
  storage: { warn: false, full: false, estimate: null as unknown, check: vi.fn(async () => undefined), reportFull: vi.fn() },
  host: {} as Record<string, unknown>,
  generate: {} as Record<string, unknown>,
  engineModelArg: undefined as unknown,
  hostArgs: undefined as Record<string, unknown> | undefined,
  rememberOpenProject: vi.fn(async () => undefined),
  closeTexture: vi.fn(),
  // The Generate store, hand-made so a test can replace its state: the same three calls zustand's useStore makes.
  generateStore: (() => {
    const listeners = new Set<() => void>();
    const store = {
      state: { atlasPreview: null as unknown, status: 'idle', unwrap: { status: 'idle' } },
      getState: () => store.state,
      getInitialState: () => store.state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      replace: (state: { atlasPreview: unknown; status: string; unwrap: { status: string } }) => {
        store.state = state;
        listeners.forEach((listener) => listener());
      },
    };
    return store;
  })(),
  exportStart: vi.fn(async () => undefined),
  leave: { showProjectList: vi.fn(async () => undefined), showSettings: vi.fn(async () => undefined), leavingForList: false },
}));

vi.mock('../../src/generation', () => {
  return {
    generateStore: wiring.generateStore,
    AtlasPreview: ({ atlas }: { atlas: unknown }) => <div data-testid="atlas-preview">{atlas === null ? 'no atlas' : 'atlas'}</div>,
    GeneratePanel: (props: { debugDisabled?: boolean; marker?: string }) => <div data-testid="generate-panel">{`debugDisabled=${String(props.debugDisabled)} ${props.marker ?? ''}`}</div>,
  };
});
vi.mock('../../src/projection/engine', () => ({ checkUvOverlap: vi.fn(), loadModel: vi.fn() }));
vi.mock('../../src/projection/mode', () => ({
  ProjectionModeView: (props: { bakeSizePx: number; inputLocked: boolean }) => <div data-testid="mode-view">{`bake=${props.bakeSizePx} locked=${String(props.inputLocked)}`}</div>,
  ProjectionsTab: (props: { auxCount: number }) => <div data-testid="projections-tab">{`aux=${props.auxCount}`}</div>,
}));
vi.mock('../../src/projects/ui/QuotaWarning', () => ({ QuotaWarning: (props: { exportDisabledReason: string | null }) => <div data-testid="quota-warning">{`reason=${props.exportDisabledReason ?? 'none'}`}</div> }));
vi.mock('../../src/viewport', () => ({
  ViewportCanvas: ({ onReady, overlay }: { onReady: (viewport: unknown) => void; overlay: (viewport: unknown) => React.ReactNode }) => {
    useEffect(() => onReady(wiring.viewport), [onReady]);
    return <div data-testid="viewport-canvas">{overlay(wiring.viewport)}</div>;
  },
  ViewportCorner: () => <div data-testid="viewport-corner" />,
  ViewportSettingsPanel: () => <div />,
}));
vi.mock('../../src/app/host/describeSetLayers', () => ({ describeSetLayers: () => ({ layers: [], auxCount: 2 }) }));
vi.mock('../../src/app/host/HostMessage', () => ({ HostMessage: ({ failure }: { failure: unknown }) => <div data-testid="host-message">{failure === null ? 'ok' : 'failed'}</div> }));
vi.mock('../../src/app/host/SavedSetsList', () => ({ SavedSetsList: (props: { disabledReason: string | null }) => <div data-testid="saved-sets">{`disabled=${props.disabledReason ?? 'none'}`}</div> }));
vi.mock('../../src/app/host/useEngineModel', () => ({ useEngineModel: (args: { project: unknown }) => { wiring.engineModelArg = args.project; return { model: null }; } }));
vi.mock('../../src/app/host/useGenerateWiring', () => ({ useGenerateWiring: () => wiring.generate }));
vi.mock('../../src/app/host/useProjectionHost', () => ({ useProjectionHost: (args: Record<string, unknown>) => { wiring.hostArgs = args; return wiring.host; } }));
vi.mock('../../src/app/openProjectMemory', () => ({ rememberOpenProject: wiring.rememberOpenProject }));
vi.mock('../../src/app/saveThumbnailFlow', () => ({ saveThumbnailFlow: vi.fn(async () => undefined) }));
vi.mock('../../src/app/textures/TexturesTab', () => ({ TexturesTab: () => <div data-testid="textures-tab" /> }));
vi.mock('../../src/app/uv/UvTab', () => ({ UvTab: () => <div data-testid="uv-tab" /> }));
vi.mock('../../src/app/uv/useUvLayout', () => ({ useUvLayout: () => ({}) }));
vi.mock('../../src/app/useLeaveProject', () => ({ useLeaveProject: () => wiring.leave }));
vi.mock('../../src/app/useProjectExport', () => ({ useProjectExport: () => ({ start: wiring.exportStart, exporting: false, error: null }) }));
vi.mock('../../src/app/useProjectLock', () => ({ useProjectLock: () => wiring.lock }));
vi.mock('../../src/app/useProjectModel', () => ({ useProjectModel: () => ({ project: wiring.model.project, error: wiring.model.error, textures: [], reload: vi.fn() }) }));
vi.mock('../../src/app/useStorageWarning', () => ({ useStorageWarning: () => wiring.storage }));
vi.mock('../../src/app/useViewportSettings', () => ({ useViewportSettings: () => ({ settings: {}, change: vi.fn() }) }));

const PROJECT = { name: 'Elder', mesh: { triangleCount: 1200, vertexCount: 700, uvSource: 'file' as const } };
const IDLE_HOST = { open: null, rows: [], disabledReason: null, enterError: null, enter: vi.fn(), leave: vi.fn(), retry: vi.fn(), discard: vi.fn(), leaveFailure: null, bakeSizePx: null, noteEdited: vi.fn(), reportModeError: vi.fn(), modeError: null };
const OPEN_HOST = { ...IDLE_HOST, open: { set: {}, session: {} }, bakeSizePx: 2048 };
const store = {} as ProjectStore;

beforeEach(() => {
  wiring.model.project = PROJECT;
  wiring.model.error = null;
  wiring.lock = 'held';
  wiring.storage.warn = false;
  wiring.host = IDLE_HOST;
  wiring.generate = { ready: true, panel: { marker: 'panel' }, settingsFailure: null };
  wiring.generateStore.replace({ atlasPreview: null, status: 'idle', unwrap: { status: 'idle' } });
  wiring.leave.leavingForList = false;
  wiring.rememberOpenProject.mockClear();
  wiring.exportStart.mockClear();
  wiring.viewport.setShadingMode.mockClear();
});
afterEach(cleanup);

describe('ProjectView', () => {
  it('R10 the status bar shows the open project\'s triangle and vertex counts and its UV status', () => {
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByText(/UV: from file/)).toBeTruthy();
    expect(screen.getByText(/1,?200/)).toBeTruthy();
    expect(screen.getByText(/700/)).toBeTruthy();
  });

  it('R10 with no model loaded the status bar shows UV: none', () => {
    wiring.model.project = null;
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByText(/UV: none/)).toBeTruthy();
  });

  it('R9 the right panel holds the Generate panel (with the debug button disabled) once the wiring is ready, and not before', () => {
    const { unmount } = render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByTestId('generate-panel').textContent).toContain('debugDisabled=true');
    expect(screen.getByTestId('generate-panel').textContent).toContain('panel');
    unmount();
    wiring.generate = { ready: false, panel: {}, settingsFailure: null };
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.queryByTestId('generate-panel')).toBeNull();
  });

  it('R8 with no set open the Projections tab lists the saved sets, with the host\'s reason when entering is blocked', async () => {
    wiring.host = { ...IDLE_HOST, disabledReason: 'Wait for the current task to finish.' };
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.queryByTestId('projections-tab')).toBeNull();
    (await screen.findByRole('tab', { name: 'Projections' })).click();
    expect((await screen.findByTestId('saved-sets')).textContent).toBe('disabled=Wait for the current task to finish.');
  });

  it('R8 an open set switches the left panel to Projections and shows its layers and the projection tools over the viewport', async () => {
    wiring.host = OPEN_HOST;
    render(<ProjectView store={store} projectId="p1" />);
    expect((await screen.findByTestId('projections-tab')).textContent).toBe('aux=2');
    expect(screen.getByTestId('mode-view').textContent).toBe('bake=2048 locked=false');
    expect(screen.queryByTestId('saved-sets')).toBeNull();
  });

  it('R8 the projection tools wait for the bake size, and lock their input while the project list is being opened', async () => {
    wiring.host = { ...OPEN_HOST, bakeSizePx: null };
    const { unmount } = render(<ProjectView store={store} projectId="p1" />);
    expect(screen.queryByTestId('mode-view')).toBeNull();
    unmount();
    wiring.host = OPEN_HOST;
    wiring.leave.leavingForList = true;
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByTestId('mode-view').textContent).toContain('locked=true');
  });

  it('generate R10 the atlas preview of a running Generate is drawn over the viewport', () => {
    wiring.generateStore.replace({ atlasPreview: new Uint8Array(1), status: 'running', unwrap: { status: 'idle' } });
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByTestId('atlas-preview').textContent).toBe('atlas');
  });

  it('mode R33 a project held by another tab shows the read-only banner and passes canWrite=false to the host', () => {
    wiring.lock = 'read-only';
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByText(/another tab/i)).toBeTruthy();
    expect(wiring.hostArgs).toMatchObject({ canWrite: false });
  });

  it('mode R33 a project this tab holds shows no banner and passes canWrite=true', () => {
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.queryByText(/another tab/i)).toBeNull();
    expect(wiring.hostArgs).toMatchObject({ canWrite: true, taskRunning: false, projectId: 'p1' });
  });

  it('A1 a model that failed to load is reported in the right panel and is not handed to the engine', () => {
    wiring.model.error = 'The model could not be read.';
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByRole('alert').textContent).toBe('The model could not be read.');
    expect(wiring.engineModelArg).toBeNull();
  });

  it('A1 a loaded model is handed to the engine', () => {
    render(<ProjectView store={store} projectId="p1" />);
    expect(wiring.engineModelArg).toBe(PROJECT);
  });

  it('mode R29 a mode error from the host is shown in the right panel', () => {
    wiring.host = { ...IDLE_HOST, modeError: 'The bake failed.' };
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByRole('alert').textContent).toBe('The bake failed.');
  });

  it('projects R13 the storage warning appears with the export blocked while a set is open', () => {
    wiring.storage.warn = true;
    wiring.host = OPEN_HOST;
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByTestId('quota-warning').textContent).toBe('reason=Exit projection mode to export.');
  });

  it('projects R13 a running task blocks the export and the storage warning says why', () => {
    wiring.storage.warn = true;
    wiring.generateStore.replace({ atlasPreview: null, status: 'running', unwrap: { status: 'idle' } });
    render(<ProjectView store={store} projectId="p1" />);
    expect(screen.getByTestId('quota-warning').textContent).toBe('reason=Wait for the current task to finish.');
    expect(wiring.hostArgs).toMatchObject({ taskRunning: true });
  });

  it('projects R5 opening the project remembers it as the last open one', () => {
    render(<ProjectView store={store} projectId="p1" />);
    expect(wiring.rememberOpenProject).toHaveBeenCalledWith(store, 'p1');
  });

  it('R4 the shading mode chosen in the top bar reaches the viewport once it exists', async () => {
    render(<ProjectView store={store} projectId="p1" />);
    expect(wiring.viewport.setShadingMode).toHaveBeenCalledWith('lit');
    await act(async () => screen.getByRole('radio', { name: 'Albedo' }).click());
    expect(wiring.viewport.setShadingMode).toHaveBeenLastCalledWith('albedo');
    await act(async () => screen.getByRole('radio', { name: 'Shaded' }).click());
  });
});

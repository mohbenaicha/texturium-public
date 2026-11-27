// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectView } from '../../src/app/ProjectView';
import { shellStore } from '../../src/app/shellStore';
import { useAddressWatcher } from '../../src/app/useAddressWatcher';
import type { StartupDecision } from '../../src/app/startup';
import { meshEditSaveStore } from '../../src/meshEdit/apply/saveState';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { setRouteGuard } from '../../src/shell/routing/routeGuard';
import { describeTooltipOf } from '../support/tooltipDescription';

// Leaving the open project and what is locked while something else owns it. The route guard, the address watcher and useLeaveProject
// are the real ones; the model, the set host, the masks, the normal session and the thumbnail are stubs that record what happened in order.
const wiring = vi.hoisted(() => {
  const log: string[] = [];
  // each step is recorded when it finishes, so a step that did not wait for the one before shows in the order
  const step = async (name: string): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    log.push(name);
  };
  const listeners = new Set<() => void>();
  const setMode = vi.fn();
  const setNotice = vi.fn();
  const generateStore = {
    state: { status: 'idle', unwrap: { status: 'idle' }, setMode, setNotice },
    getState: () => generateStore.state,
    getInitialState: () => generateStore.state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    replace: (status: string, unwrap: string) => {
      generateStore.state = { status, unwrap: { status: unwrap }, setMode, setNotice };
      listeners.forEach((listener) => listener());
    },
  };
  const masksController = { flush: async () => (await step('flush masks'), true), state: () => null, message: () => null, subscribe: () => () => undefined, replace: () => undefined };
  const normalSession = { flush: () => step('flush normal') };
  return {
    log,
    step,
    generateStore,
    setMode,
    setNotice,
    masksController,
    normalSession,
    viewport: { setShadingMode: () => undefined, resetView: () => undefined, modelAsset: () => undefined },
    materials: [{ index: 0, name: 'Body' }],
    lock: 'held' as string,
    host: {} as Record<string, unknown>,
    downloadArgs: undefined as Record<string, unknown> | undefined,
    meshBusy: undefined as boolean | undefined,
    meshRunning: false,
    editorLeave: null as null | (() => Promise<boolean>),
  };
});

vi.mock('../../src/generation', () => ({
  generateStore: wiring.generateStore,
  GeneratePanel: (props: { onSetUpCustom?: () => void }) => <div>{props.onSetUpCustom && <button onClick={props.onSetUpCustom}>open custom setup</button>}</div>,
}));
vi.mock('../../src/app/generate/SetupOverlayHost', () => ({ SetupOverlayHost: () => <div data-testid="setup-overlay" /> }));
vi.mock('../../src/projection/engine', () => ({ checkUvOverlap: vi.fn(), loadModel: vi.fn() }));
vi.mock('../../src/projection/mode', () => ({
  ProjectionModeView: (props: { inputLocked: boolean }) => <div data-testid="mode-view">{`locked=${String(props.inputLocked)}`}</div>,
  ProjectionsTab: () => <div />,
}));
vi.mock('../../src/projects/ui/QuotaWarning', () => ({ QuotaWarning: () => <div /> }));
vi.mock('../../src/viewport', () => ({
  ViewportCanvas: ({ onReady, overlay }: { onReady: (viewport: unknown) => void; overlay: (viewport: unknown) => React.ReactNode }) => {
    useEffect(() => onReady(wiring.viewport), [onReady]);
    return <div>{overlay(wiring.viewport)}</div>;
  },
  ViewportCorner: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ViewportSettingsPanel: () => <div />,
  ORBIT_SHORTCUTS: { id: 'orbit', entries: [] },
}));
vi.mock('../../src/meshEdit/ui/MeshEditView', () => ({ MeshEditView: () => <div data-testid="mesh-edit-view" /> }));
vi.mock('../../src/app/meshEdit/useMeshEditMode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/app/meshEdit/useMeshEditMode')>();
  return {
    useMeshEditMode: (options: Parameters<typeof actual.useMeshEditMode>[0]) => {
      wiring.meshBusy = options.busy;
      const real = actual.useMeshEditMode(options);
      return { ...real, ...(wiring.meshRunning ? { running: {} } : {}), requestLeave: wiring.editorLeave ?? real.requestLeave };
    },
  };
});
vi.mock('../../src/app/host/describeSetLayers', () => ({ describeSetLayers: () => ({ layers: [] }) }));
vi.mock('../../src/app/host/useLayerPictures', () => ({ createLayerPictureDeps: () => ({}), useLayerPictures: () => [] }));
vi.mock('../../src/app/host/HostMessage', () => ({ HostMessage: () => <div /> }));
vi.mock('../../src/app/host/SavedSetsList', () => ({ SavedSetsList: () => <div /> }));
vi.mock('../../src/app/host/useEngineModel', () => ({ useEngineModel: () => ({ model: { id: 'engine-model' } }) }));
vi.mock('../../src/app/host/useGenerateWiring', () => ({ useGenerateWiring: () => ({ ready: true, panel: {}, settingsFailure: null }) }));
vi.mock('../../src/app/host/useProjectionHost', () => ({ useProjectionHost: () => wiring.host }));
vi.mock('../../src/shell/openProjectMemory', () => ({ rememberOpenProject: async () => undefined, forgetOpenProject: () => wiring.step('forget') }));
vi.mock('../../src/app/saveThumbnailFlow', () => ({ saveThumbnailFlow: () => wiring.step('thumbnail') }));
vi.mock('../../src/app/useProjectThumbnail', () => ({ useProjectThumbnail: () => undefined }));
vi.mock('../../src/app/textures/TexturesTab', () => ({ TexturesTab: (props: { lockReason: string | null }) => <div data-testid="textures-tab" data-lock={props.lockReason ?? 'none'} /> }));
vi.mock('../../src/app/textures/useAppliedPictures', () => ({ useAppliedPictures: () => ({ unreadable: new Set() }) }));
vi.mock('../../src/app/useModelDownload', () => ({
  useModelDownload: (args: Record<string, unknown>) => {
    wiring.downloadArgs = args;
    return { start: async () => undefined, downloading: false, message: null, disabledReason: null };
  },
}));
vi.mock('../../src/app/textures/useOrphanPictureSweep', () => ({ useOrphanPictureSweep: () => undefined }));
vi.mock('../../src/app/generate/useOrphanSetFileSweep', () => ({ useOrphanSetFileSweep: () => undefined }));
vi.mock('../../src/app/uv/UvTab', () => ({ UvTab: () => <div /> }));
vi.mock('../../src/app/uv/useUvLayout', () => ({ useUvLayout: () => ({}) }));
vi.mock('../../src/app/masks/useMasksController', () => ({
  useMasksController: () => ({ controller: wiring.masksController, state: null, overlayOn: false, setOverlayOn: () => undefined, opacity: 0.5, setOpacity: () => undefined, setHighlight: () => undefined }),
}));
vi.mock('../../src/app/normal/useNormalReauthor', () => ({
  useNormalReauthor: () => ({ rows: [], state: {}, preview: null, panelOpen: false, openPictureId: null, message: null, enter: () => undefined, session: wiring.normalSession }),
}));
vi.mock('../../src/app/normal/NormalPanel', () => ({ NormalPanel: () => <div /> }));
vi.mock('../../src/app/normal/NormalToolbar', () => ({ NormalToolbar: () => <div /> }));
vi.mock('../../src/shell/usePanelWidths', () => ({
  usePanelWidths: () => ({ widths: { left: 296, right: 288 }, loaded: true, resize: () => undefined, commit: () => undefined, reset: () => undefined, limits: () => ({ min: 220, max: 560 }) }),
}));
vi.mock('../../src/app/useProjectExport', () => ({ useProjectExport: () => ({ start: async () => undefined, exporting: false, error: null }) }));
vi.mock('../../src/shell/useProjectLock', () => ({ useProjectLock: () => wiring.lock }));
vi.mock('../../src/app/useProjectModel', () => ({
  useProjectModel: () => ({ project: { name: 'Elder', mesh: { triangleCount: 12, vertexCount: 7, uvSource: 'file' } }, loading: false, error: null, textures: [], materials: wiring.materials, modelKey: 1, reload: async () => null, refreshProject: async () => undefined }),
}));
vi.mock('../../src/shell/useStorageWarning', () => ({ useStorageWarning: () => ({ warn: false, full: false, estimate: null, check: async () => undefined, reportFull: () => undefined }) }));
vi.mock('../../src/shell/useViewportSettings', () => ({ useViewportSettings: () => ({ settings: {}, change: () => undefined }) }));

const STORE = { name: 'project-store' } as unknown as ProjectStore;
const WAIT = 'Wait for the current task to finish.';
const EXIT = 'Exit projection mode to export.';
const OTHER_TAB = 'This project is open in another tab.';
const PROJECT_HASH = '#/p/p1';
const SETTINGS_HASH = '#/settings/models';

const hostWith = (open: boolean, left = true, busy = false) => ({
  open: open ? { set: { id: 'set-1' }, session: {} } : null,
  busy,
  rows: [],
  disabledReason: null,
  enterError: null,
  leaveFailure: null,
  modeError: null,
  bakeSizePx: open ? 2048 : null,
  leave: vi.fn(async (how: string) => {
    await wiring.step(`leave ${how}`);
    return left;
  }),
});

const view = () => <ProjectView store={STORE} projectId="p1" />;
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;
const settle = (): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
const recordNavigation = (): void => void wiring.log.push(`navigate ${window.location.hash}`);

const startupStore = { loadProject: async () => ({ ok: true }), loadAppSettings: async () => ({}), saveAppSettings: async () => undefined } as unknown as Parameters<typeof useAddressWatcher>[0];
const ON_PROJECT: StartupDecision = { route: { view: 'project', id: 'p1' }, replaceHash: null, notice: null };

/** The project view under the real address watcher; `route` shows which view the watcher accepted. */
function Watched(): React.JSX.Element {
  const { route } = useAddressWatcher(startupStore, ON_PROJECT);
  return (
    <>
      <output data-testid="route">{route.view}</output>
      {view()}
    </>
  );
}

async function typeAddress(hash: string): Promise<void> {
  await act(async () => void (window.location.hash = hash));
  await settle(); // jsdom reports hashchange on a later turn, and the stubbed steps take a turn each
  await settle();
}

const acceptedView = (): string | null => screen.getByTestId('route').textContent;

beforeEach(async () => {
  shellStore.setState(shellStore.getInitialState(), true);
  meshEditSaveStore.getState().finish();
  wiring.generateStore.replace('idle', 'idle');
  wiring.setMode.mockClear();
  wiring.setNotice.mockClear();
  wiring.lock = 'held';
  wiring.host = hostWith(false);
  wiring.meshRunning = false;
  wiring.editorLeave = null;
  window.removeEventListener('hashchange', recordNavigation);
  window.location.hash = PROJECT_HASH;
  await new Promise((resolve) => setTimeout(resolve, 20));
  wiring.log.length = 0;
});
afterEach(() => {
  window.removeEventListener('hashchange', recordNavigation);
  cleanup();
  setRouteGuard(null);
});

describe('ProjectView: the route guard (an address change by Back, Forward or typing)', () => {
  it.each([
    ['a Generate run', 'running', 'idle'],
    ['an unwrap', 'idle', 'running'],
  ])('projects R15 while %s is active the address is put back, the notice says to wait, and nothing is left or saved', async (_name, status, unwrap) => {
    const host = hostWith(true);
    wiring.host = host;
    wiring.editorLeave = vi.fn(async () => true);
    wiring.generateStore.replace(status, unwrap);
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    expect(window.location.hash).toBe(PROJECT_HASH);
    expect(acceptedView()).toBe('project');
    expect(wiring.setNotice).toHaveBeenCalledWith(WAIT);
    expect(wiring.editorLeave).not.toHaveBeenCalled(); // the running task is asked about before the mesh edit
    expect(host.leave).not.toHaveBeenCalled();
    expect(wiring.log).toEqual([]);
  });

  it('projects R15 mask-mode R14 normal-reauthor R13 with a set open the set is left, then the masks and the normal map are saved, and the move happens', async () => {
    wiring.host = hostWith(true);
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    await waitFor(() => expect(acceptedView()).toBe('settings'));
    expect(wiring.log).toEqual(['leave exit', 'flush masks', 'flush normal']);
    expect(window.location.hash).toBe(SETTINGS_HASH);
    expect(wiring.setNotice).not.toHaveBeenCalled();
  });

  it('projects R15 a set that cannot be left keeps the address, and nothing is flushed', async () => {
    wiring.host = hostWith(true, false);
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    expect(wiring.log).toEqual(['leave exit']);
    expect(window.location.hash).toBe(PROJECT_HASH);
    expect(acceptedView()).toBe('project');
  });

  it('mask-mode R14 normal-reauthor R13 with no set open the pending saves are flushed and the move happens', async () => {
    const host = hostWith(false);
    wiring.host = host;
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    await waitFor(() => expect(acceptedView()).toBe('settings'));
    expect(wiring.log).toEqual(['flush masks', 'flush normal']);
    expect(host.leave).not.toHaveBeenCalled();
  });

  it('mesh edit R4 an editor that answers stay refuses the move, and the set is not left', async () => {
    const host = hostWith(true);
    wiring.host = host;
    wiring.editorLeave = vi.fn(async () => false);
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    expect(wiring.editorLeave).toHaveBeenCalledTimes(1);
    expect(host.leave).not.toHaveBeenCalled();
    expect(wiring.log).toEqual([]);
    expect(window.location.hash).toBe(PROJECT_HASH);
    expect(acceptedView()).toBe('project');
  });

  it('mesh edit R4 an editor that lets go is asked first, then the set is left', async () => {
    wiring.host = hostWith(true);
    wiring.editorLeave = async () => {
      await wiring.step('editor');
      return true;
    };
    render(<Watched />);
    await typeAddress(SETTINGS_HASH);
    await waitFor(() => expect(acceptedView()).toBe('settings'));
    expect(wiring.log).toEqual(['editor', 'leave exit', 'flush masks', 'flush normal']);
  });
});

describe('ProjectView: the Projects and Settings buttons', () => {
  const press = async (name: string): Promise<void> => {
    window.addEventListener('hashchange', recordNavigation);
    await act(async () => void fireEvent.click(button(name)));
  };

  it('projects R13 R15 Projects with a set open flushes, leaves the set, flushes again, takes the thumbnail, forgets the project, then shows the list', async () => {
    wiring.host = hostWith(true);
    render(view());
    await press('Projects');
    await waitFor(() => expect(wiring.log).toContain('navigate #/projects'));
    expect(wiring.log).toEqual(['flush masks', 'flush normal', 'leave exit', 'flush masks', 'flush normal', 'thumbnail', 'forget', 'navigate #/projects']);
  });

  it('projects R13 R15 Settings with a set open flushes, leaves the set, flushes again, then shows Settings', async () => {
    wiring.host = hostWith(true);
    render(view());
    await press('Settings');
    await waitFor(() => expect(wiring.log).toContain('navigate #/settings/api-keys'));
    expect(wiring.log).toEqual(['flush masks', 'flush normal', 'leave exit', 'flush masks', 'flush normal', 'navigate #/settings/api-keys']);
  });

  it.each(['Projects', 'Settings'])('projects R15 %s with a set that cannot be left flushes once and stays', async (name) => {
    wiring.host = hostWith(true, false);
    render(view());
    await press(name);
    await settle();
    await settle();
    expect(wiring.log).toEqual(['flush masks', 'flush normal', 'leave exit']);
    expect(window.location.hash).toBe(PROJECT_HASH);
  });

  it('projects R15 the buttons do not ask the mesh editor, unlike the route guard', async () => {
    wiring.editorLeave = vi.fn(async () => false);
    render(view());
    await press('Settings');
    await waitFor(() => expect(wiring.log).toContain('navigate #/settings/api-keys'));
    expect(wiring.log).toEqual(['flush masks', 'flush normal', 'navigate #/settings/api-keys']);
    expect(wiring.editorLeave).not.toHaveBeenCalled();
  });

  it('projects R15 the address change a button makes is not asked about again by the guard', async () => {
    const host = hostWith(true);
    wiring.host = host;
    render(<Watched />);
    await act(async () => void fireEvent.click(button('Settings')));
    await waitFor(() => expect(acceptedView()).toBe('settings'));
    await settle();
    expect(host.leave).toHaveBeenCalledTimes(1);
  });

  it('projects R15 the open set takes no edits while Projects is saving it, and does again once the leave failed', async () => {
    wiring.host = hostWith(true, false);
    render(view());
    expect(screen.getByTestId('mode-view').textContent).toBe('locked=false');
    await act(async () => void fireEvent.click(button('Projects')));
    await waitFor(() => expect(screen.getByTestId('mode-view').textContent).toBe('locked=true'));
    await waitFor(() => expect(screen.getByTestId('mode-view').textContent).toBe('locked=false'));
  });
});

describe('ProjectView: what is locked', () => {
  interface LockRow {
    setOpen: boolean;
    task: boolean;
    storing: boolean;
    write: boolean;
    exportReason: string | null; // projects R13
    downloadReason: string | null; // textures R16
    pictureReason: string | null; // textures R18
    inert: boolean; // mesh edit R33: the top bar and both panels
  }
  const row = (setOpen: boolean, task: boolean, storing: boolean, write: boolean, exportReason: string | null, downloadReason: string | null, pictureReason: string | null, inert: boolean): LockRow => ({ setOpen, task, storing, write, exportReason, downloadReason, pictureReason, inert });

  const ROWS: LockRow[] = [
    row(false, false, false, true, null, null, null, false),
    row(false, false, false, false, null, null, OTHER_TAB, false),
    row(false, false, true, true, null, WAIT, WAIT, true),
    row(false, false, true, false, null, WAIT, OTHER_TAB, true),
    row(false, true, false, true, WAIT, WAIT, WAIT, false),
    row(false, true, false, false, WAIT, WAIT, OTHER_TAB, false),
    row(false, true, true, true, WAIT, WAIT, WAIT, true),
    row(false, true, true, false, WAIT, WAIT, OTHER_TAB, true),
    row(true, false, false, true, EXIT, WAIT, WAIT, false),
    row(true, false, false, false, EXIT, WAIT, OTHER_TAB, false),
    row(true, false, true, true, EXIT, WAIT, WAIT, true),
    row(true, false, true, false, EXIT, WAIT, OTHER_TAB, true),
    row(true, true, false, true, EXIT, WAIT, WAIT, false),
    row(true, true, false, false, EXIT, WAIT, OTHER_TAB, false),
    row(true, true, true, true, EXIT, WAIT, WAIT, true),
    row(true, true, true, false, EXIT, WAIT, OTHER_TAB, true),
  ];

  const inertRegions = (): boolean[] => ['shell-top', 'shell-left', 'shell-right'].map((region) => screen.getByTestId(region).hasAttribute('inert'));

  function expectLocks(expected: LockRow): void {
    const exportButton = button('Export project');
    expect(exportButton.disabled).toBe(expected.exportReason !== null);
    if (expected.exportReason !== null) expect(describeTooltipOf(exportButton)).toContain(expected.exportReason);
    expect(button('Settings').disabled).toBe(expected.task);
    expect(wiring.downloadArgs?.['blockReason']).toBe(expected.downloadReason);
    expect(screen.getByTestId('textures-tab').getAttribute('data-lock')).toBe(expected.pictureReason ?? 'none');
    expect(wiring.meshBusy).toBe(expected.downloadReason !== null); // mesh edit R2
    expect(inertRegions()).toEqual([expected.inert, expected.inert, expected.inert]);
  }

  it.each(ROWS)('projects R13 textures R16 R18 mesh edit R2 R33 set open $setOpen, task $task, storing edits $storing, writable $write', (expected) => {
    wiring.host = hostWith(expected.setOpen);
    wiring.lock = expected.write ? 'held' : 'read-only';
    if (expected.task) wiring.generateStore.replace('running', 'idle');
    if (expected.storing) meshEditSaveStore.getState().begin();
    render(view());
    act(() => shellStore.getState().setLeftTab('textures')); // an open set switches to Projections
    expectLocks(expected);
  });

  it('mesh edit R33 edits whose storing failed lock as much as edits still being stored, until they are stored or dropped', () => {
    render(view());
    act(() => meshEditSaveStore.getState().begin());
    act(() => meshEditSaveStore.getState().fail('no room'));
    expectLocks(row(false, false, true, true, null, WAIT, WAIT, true));
    act(() => meshEditSaveStore.getState().finish());
    expectLocks(row(false, false, false, true, null, null, null, false));
  });

  it('textures R16 R18 a set being entered or left locks the pictures and the download, not Export', () => {
    wiring.host = hostWith(false, true, true);
    render(view());
    expectLocks(row(false, false, false, true, null, WAIT, WAIT, false));
  });

  it('mesh edit R2 a running mesh edit makes the top bar and both panels inert', () => {
    wiring.meshRunning = true;
    render(view());
    expect(inertRegions()).toEqual([true, true, true]);
  });

  it('custom R30 mesh edit R2 R33 the setup overlay locks the top bar and the left panel only, keeps Edit mesh busy, and storing edits adds the right panel', () => {
    render(view());
    fireEvent.click(button('open custom setup'));
    expect(inertRegions()).toEqual([true, true, false]);
    expect(wiring.meshBusy).toBe(true);
    expect(wiring.downloadArgs?.['blockReason']).toBeNull();
    act(() => meshEditSaveStore.getState().begin());
    expect(inertRegions()).toEqual([true, true, true]);
  });
});

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { RunError } from '../../generation';
import { DEFAULT_TEXTURE_SIZE, type TextureSize } from '../../textureSize/textureSize';
import { createSession, type BakeResult, type EngineError, type LoadedModel, type ProjectionSession } from '../../projection/engine';
import { flushOnTabHide } from '../../projects/autosave/flushOnTabHide';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ModelMaterialRecord, Viewport } from '../../viewport';
import type { MasksController } from '../masks/MasksController';
import { runDeleteSet } from './deleteSetFlow';
import { encodeBakePng } from './encodeBakePng';
import { handStartToSession, runEnterSet } from './enterSetFlow';
import { computeBakeSizePx, describeEnterAvailability, initialHostState, reduceHostState, type LeaveFailure, type OpenSet } from './hostState';
import { waitForPaint } from '../waitForPaint';
import { useContextRebuild } from './useContextRebuild';
import { runDiscardSet, runLeaveSet, runSwitchAway } from './leaveSetFlow';
import { loadSavedSetRows, type SavedSetRow } from './loadSavedSetRows';
import { createSetAutosave, type SetAutosave } from './setAutosave';
import { createStartReaders } from './createStartReaders';

interface ProjectionHostDeps {
  createSession: typeof createSession;
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  encodePng: (result: BakeResult) => Promise<Blob>;
  waitForPaint: () => Promise<void>;
}

const defaultDeps: ProjectionHostDeps = { createSession, decodeImage: (blob) => createImageBitmap(blob), encodePng: encodeBakePng, waitForPaint };

export interface ProjectionHostOptions {
  store: Pick<ProjectStore, 'loadProject' | 'loadSet' | 'deleteSet' | 'readBlob' | 'loadBrushTiles' | 'saveLayerValues' | 'saveMaxAngle' | 'saveBrushTiles' | 'saveBake' | 'applyPicture' | 'markSetBaked'>;
  masks?: Pick<MasksController, 'bake' | 'flush'>; // a Bake masks hands its labels to the project's masks controller (mask-mode R13); a projection opens only after its pending save (R14)
  projectId: string;
  viewport: (Pick<Viewport, 'renderer' | 'on'> & Partial<Pick<Viewport, 'modelAsset'>>) | null;
  engineModel: LoadedModel | null;
  canWrite: boolean; // false while another tab holds the project (R33)
  taskRunning: boolean; // Generate or Generate UV is running (R33)
  reportFull: () => void; // the store is full or unavailable: the quota warning
  materials: readonly ModelMaterialRecord[] | null; // the shown model's materials: a Bake is applied to all of them (textures R12)
  onPicturesChanged: () => void; // a Bake stored a picture (and applied it): the project's pictures and slots are read again
  deps?: ProjectionHostDeps;
  textureSizePx?: TextureSize; // projects R18: what Bake and the start image are made at
}

export interface ProjectionHost {
  rows: readonly SavedSetRow[];
  open: OpenSet | null;
  busy: boolean;
  entering: boolean; // a set is being built for Enter (the viewport shows the projecting overlay)
  enterError: RunError | null;
  leaveFailure: LeaveFailure | null;
  modeError: string | null; // what the open mode reported through onError
  disabledReason: string | null; // why Enter is off, or null
  bakeSizePx: number | null; // the size the toolbar bakes at; null while no set is open
  enter: (setId: string) => Promise<void>;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: refused, and the session is disposed
  removeSet: (setId: string) => Promise<void>; // R35: after the person confirmed; a failure shows as enterError
  noteEdited: () => void; // ProjectionModeView.onEdited
  reportModeError: (error: EngineError) => void; // ProjectionModeView.onError
  hiddenTexelsFor: (sizePx: number) => Uint8Array | null; // the texels under hidden triangles, for the toolbar's bake (mesh edit R30)
  leave: (kind: 'exit' | 'bake', bake?: BakeResult, hiddenTexels?: Uint8Array | null) => Promise<boolean>; // true: left; a Bake passes the hidden-texel mask the bake was made with
  retry: () => Promise<void>;
  discard: () => void; // "Leave without saving", after the person confirmed
  refreshRows: () => Promise<void>;
}

interface LiveSet {
  set: SavedSetRecord;
  session: ProjectionSession;
  autosave: SetAutosave;
  stopTabHideFlush: () => void;
  hiddenTexels?: Uint8Array | null; // from the last Bake, kept for a retry
}

/**
 * Mode R31-R34: the app side of projection mode for one open project: the saved-sets list, entering a set, autosaving it,
 * leaving it (Exit or Bake) and giving it up when the project is left.
 */
export function useProjectionHost(options: ProjectionHostOptions): ProjectionHost {
  const { store, masks, projectId, viewport, engineModel, canWrite, taskRunning, reportFull, materials, onPicturesChanged, deps = defaultDeps, textureSizePx = DEFAULT_TEXTURE_SIZE } = options;
  const [state, dispatch] = useReducer(reduceHostState, initialHostState);
  const live = useRef<LiveSet | null>(null);
  const working = useRef(false); // an Enter or a leave is running: a second one is refused at once
  const alive = useRef(true);
  const latest = useRef({ reportFull });
  latest.current = { reportFull };

  // The reads of what is already there (start image, start maps, hidden texels, existing masks) over the model the viewport shows.
  const readers = useMemo(() => (viewport === null ? null : createStartReaders({ store, projectId, asset: () => viewport.modelAsset?.() })), [store, projectId, viewport]);
  const hiddenTexelsFor = useCallback((sizePx: number): Uint8Array | null => readers?.hiddenTexelsFor(sizePx) ?? null, [readers]);

  const lastRead = useRef(0); // numbers the reads of the rows: only the latest one is shown, so an older read cannot bring a deleted row back
  const refreshRows = useCallback(async (): Promise<void> => {
    lastRead.current += 1;
    const mine = lastRead.current;
    const rows = await loadSavedSetRows(store, projectId);
    if (alive.current && mine === lastRead.current) dispatch({ type: 'rows-loaded', rows });
  }, [store, projectId]);

  useEffect(() => {
    alive.current = true;
    void refreshRows();
    return () => {
      alive.current = false;
      const current = live.current;
      if (current !== null && !working.current) {
        // R34: an in-flight leave finishes (or gives up) the session itself
        live.current = null;
        current.stopTabHideFlush();
        void runSwitchAway(current, () => latest.current.reportFull());
      }
      dispatch({ type: 'reset' });
    };
  }, [refreshRows]);

  const openSet = useCallback(
    (set: SavedSetRecord, session: ProjectionSession): void => {
      const autosave = createSetAutosave({ store, onFull: () => latest.current.reportFull() });
      // engine R70: a hidden tab cannot wait for a release on its way, so the state is read at once and then written
      const flushNow = (): Promise<unknown> => {
        if (session.settling) autosave.noteEdited(set.id, session);
        return autosave.flush();
      };
      live.current = { set, session, autosave, stopTabHideFlush: flushOnTabHide({ flush: flushNow }) };
      dispatch({ type: 'entered', set, session });
    },
    [store],
  );

  const enter = useCallback(
    async (setId: string): Promise<void> => {
      if (!canWrite || taskRunning || working.current || live.current !== null) return;
      if (viewport === null || engineModel === null) {
        dispatch({ type: 'enter-failed', error: { category: 'engine', retryable: true, message: 'The model is not ready yet.' } });
        return;
      }
      working.current = true;
      dispatch({ type: 'entering' });
      await masks?.flush(); // mask-mode R14: the owned pictures are current on disk before a projection opens
      const outcome = await runEnterSet(projectId, setId, { store, engine: { createSession: deps.createSession }, renderer: viewport.renderer, model: engineModel, ...(materials ? { materials } : {}), decodeImage: deps.decodeImage, waitForPaint: deps.waitForPaint, textureSizePx, ...(readers === null ? {} : { readAlbedoStart: readers.readAlbedoStart, readExistingLabels: readers.readExistingLabels }) });
      working.current = false;
      if (!alive.current) {
        if (outcome.ok) outcome.value.session.dispose(); // the project was left meanwhile
        return;
      }
      if (outcome.ok) openSet(outcome.value.set, outcome.value.session);
      else dispatch({ type: 'enter-failed', error: outcome.error });
    },
    [canWrite, taskRunning, viewport, engineModel, projectId, store, masks, deps, openSet, materials, readers, textureSizePx],
  );

  const enterGenerated = useCallback(
    (set: SavedSetRecord, session: ProjectionSession): boolean => {
      if (!alive.current || !canWrite || working.current || live.current !== null) {
        session.dispose();
        return false;
      }
      // Engine R56, R57: the set opens only once its session has the existing texture or masks, so no bake can run without them.
      working.current = true;
      dispatch({ type: 'entering' });
      const handover = (async (): Promise<void> => {
        await Promise.resolve(masks?.flush()).catch(() => undefined); // mask-mode R14: the owned pictures are current on disk before a projection opens
        if (viewport !== null && readers !== null) await handStartToSession(set, session, { renderer: viewport.renderer, textureSizePx, readAlbedoStart: readers.readAlbedoStart, readExistingLabels: readers.readExistingLabels });
      })();
      void handover.then(() => {
        working.current = false;
        if (!alive.current) {
          session.dispose(); // the project was left meanwhile
          return;
        }
        openSet(set, session);
        void refreshRows();
      });
      return true;
    },
    [canWrite, openSet, refreshRows, viewport, readers, masks, textureSizePx],
  );

  const noteEdited = useCallback((): void => {
    const current = live.current;
    if (current === null) return;
    const note = (): void => {
      if (live.current !== current) return; // a leave in between reads the state itself
      if (current.session.settling) void current.session.settled().then(note); // engine R69: also when another release has started since
      else current.autosave.noteEdited(current.set.id, current.session); // a failed export surfaces when leaving
    };
    note();
  }, []);

  const reportModeError = useCallback((error: EngineError): void => dispatch({ type: 'mode-error', message: error.message }), []);
  useContextRebuild({ viewport, session: state.open?.session ?? null, paused: state.busy, onError: (message) => dispatch({ type: 'mode-error', message }) });

  const leave = useCallback(
    async (kind: 'exit' | 'bake', bake?: BakeResult, hiddenTexels?: Uint8Array | null): Promise<boolean> => {
      const current = live.current;
      if (current === null || working.current) return false;
      working.current = true;
      dispatch({ type: 'leaving' });
      if (hiddenTexels !== undefined) current.hiddenTexels = hiddenTexels; // kept for a retry of the same leave
      const outcome = await runLeaveSet(kind, { ...current, ...(bake === undefined ? {} : { bake }) }, { store, encodePng: deps.encodePng, materials, masks, ...(readers === null ? {} : { readStartMaps: readers.readStartMaps }) });
      working.current = false;
      if (!outcome.ok) {
        if (alive.current) dispatch({ type: 'leave-failed', kind, ...(bake === undefined ? {} : { bake }), error: outcome.error });
        else {
          live.current = null; // the view closed during the attempt: save what can be saved and let the session go
          current.stopTabHideFlush();
          void runSwitchAway(current, () => latest.current.reportFull());
        }
        return false;
      }
      live.current = null;
      current.stopTabHideFlush();
      if (!alive.current) return true;
      dispatch({ type: 'left' });
      void refreshRows();
      if (kind === 'bake') onPicturesChanged();
      if (outcome.notice !== undefined) dispatch({ type: 'mode-error', message: outcome.notice });
      return true;
    },
    [store, masks, deps, materials, readers, refreshRows, onPicturesChanged],
  );

  const removeSet = useCallback(
    async (setId: string): Promise<void> => {
      if (!canWrite || taskRunning || working.current || live.current !== null) return;
      working.current = true;
      dispatch({ type: 'deleting' });
      const failure = await runDeleteSet(setId, projectId, store);
      if (alive.current) await refreshRows(); // also after a failure: some of the set's files may be gone
      working.current = false; // busy until the rows are read again, so no Enter or second delete runs against the old rows
      if (!alive.current) return;
      if (failure !== null) {
        dispatch({ type: 'enter-failed', error: failure });
        return;
      }
      dispatch({ type: 'deleted' }); // the set's bake is a picture of the project and stays (textures R14)
    },
    [canWrite, taskRunning, store, projectId, refreshRows],
  );

  const retry = useCallback(async (): Promise<void> => {
    if (state.leaveFailure !== null) await leave(state.leaveFailure.kind, state.leaveFailure.bake);
  }, [state.leaveFailure, leave]);

  const discard = useCallback((): void => {
    const current = live.current;
    if (current === null || working.current) return;
    live.current = null;
    current.stopTabHideFlush();
    runDiscardSet(current);
    dispatch({ type: 'left' });
    void refreshRows();
  }, [refreshRows]);

  const bakeSizePx = state.open === null || viewport === null ? null : computeBakeSizePx(textureSizePx, viewport.renderer.capabilities.maxTextureSize);

  return {
    rows: state.rows,
    open: state.open,
    busy: state.busy,
    entering: state.entering,
    enterError: state.enterError,
    leaveFailure: state.leaveFailure,
    modeError: state.modeError,
    disabledReason: describeEnterAvailability({ canWrite, busy: state.busy || taskRunning }),
    bakeSizePx,
    enter,
    enterGenerated,
    removeSet,
    noteEdited,
    reportModeError,
    hiddenTexelsFor,
    leave,
    retry,
    discard,
    refreshRows,
  };
}

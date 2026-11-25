import { isGreyHeight } from '../../generation/normal/height/isGreyHeight';
import type { PixelPicture, UvMesh } from '../../generation/normal/uprightTypes';
import { ADOPTED_PARAMS, type ReauthorParams } from '../../normalRecipe/reauthorParams';
import type { NormalRecipeRecord } from '../../projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../projects/records/pictureRecords';
import { decideRowEnter, type EnterContext } from './decideRowEnter';
import { reauthorReducer } from './reauthorReducer';
import { initialReauthorState, type ReauthorEffect, type ReauthorEvent, type ReauthorState } from './reauthorTypes';
import { createHeightWorkerRunner } from './HeightWorkerRunner';
import { createReauthorJobRunner, type ReauthorJobOutcome, type ReauthorWorkerLike } from './ReauthorJobRunner';
import { createSaveScheduler } from './ReauthorSaveScheduler';
import { writeNormalEdit, type NormalEditWrite } from './writeNormalEdit';

/** What the session needs from the app, bound to one project. Every port is a plain function so a test replaces it with a fake. */
export interface ReauthorSessionPorts {
  enterContext(pictureId: string): EnterContext;
  readPicture(pictureId: string): { picture: PictureRecord; recipe: NormalRecipeRecord | undefined } | undefined;
  getMesh(): UvMesh | null;
  store: { readBlob(key: string): Promise<Blob | null>; saveNormalEdit: NormalEditWrite['saveNormalEdit'] };
  codec: { decodePng(blob: Blob): Promise<PixelPicture>; encodePng: NormalEditWrite['encodePng'] };
  viewport: { showNormalPixels(pictureId: string, pixels: PixelPicture): void; resyncNormalPicture(pictureId: string): void };
  createWorker(): ReauthorWorkerLike;
  notify(message: string): void;
  setPanelOpen(open: boolean): void;
}

export interface NormalReauthorSession {
  getState(): ReauthorState;
  getPreview(): PixelPicture | null; // R3: the pixels the viewport shows (the stored picture until the first job is done); null while loading or closed
  subscribe(listener: () => void): () => void;
  open(pictureId: string): Promise<void>; // resolves when the panel is open, or closed again because the file could not be loaded
  drag(values: Partial<ReauthorParams>): void;
  release(values: Partial<ReauthorParams>): void;
  reset(): void;
  close(): Promise<void>; // resolves when the panel is closed (R14)
  flush(): Promise<void>; // resolves when everything is saved or the write failed; the panel stays open (R13)
  discard(reason: 'deleted' | 'unloaded'): void;
}

/** What one open panel holds; dropped when it closes (R21). */
interface LoadedPicture {
  pictureId: string;
  kind: 'height' | 'normal'; // a height picture lives in the worker (normal-height-edit R15); a normal one is posted with every job
  loadId: number; // the worker's cache key for a height picture
  base: PixelPicture | null; // null for a height picture: the worker holds it
  baseFile: Blob | null; // the picture's own file, kept only until the first write of a picture with no recipe (R16)
  mesh: UvMesh;
  hasRecipe: boolean;
  shown: PixelPicture | null; // the pixels the viewport shows: what a write stores
  preview: PixelPicture | null; // what the panel's preview shows: `shown`, or the stored picture before the first job
}

/**
 * The normal panel's session (normal-reauthor architecture.md): the reducer decides, this object carries out the effects through the job runner, the save scheduler and the ports.
 * A write that finishes after the panel was released is ignored (each open has its own epoch), so it can never reach a later panel.
 */
export function createNormalReauthorSession(ports: ReauthorSessionPorts): NormalReauthorSession {
  let state = initialReauthorState();
  let epoch = 0;
  let pictureId: string | null = null;
  let loaded: LoadedPicture | null = null;
  let latestResult: { jobId: number; pixels: PixelPicture } | null = null;
  let opening: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();
  let waiters: (() => void)[] = [];

  const onOutcome = (outcome: ReauthorJobOutcome): void => {
    if (outcome.kind === 'done') {
      latestResult = { jobId: outcome.jobId, pixels: outcome.pixels };
      dispatch({ kind: 'JobDone', jobId: outcome.jobId });
      latestResult = null;
    } else {
      dispatch({ kind: 'JobFailed', jobId: outcome.jobId });
    }
  };
  const runner = createReauthorJobRunner(ports.createWorker, onOutcome); // a picture with a base normal: a fresh worker per job
  const heightRunner = createHeightWorkerRunner(ports.createWorker, onOutcome); // a picture with a height: one worker for the panel's life
  const scheduler = createSaveScheduler(() => dispatch({ kind: 'SaveTimer' }));

  function resolveWaiters(): void {
    const ready = waiters;
    waiters = [];
    for (const resolve of ready) resolve();
  }

  function dispatch(event: ReauthorEvent): void {
    const result = reauthorReducer(state, event);
    state = result.state;
    for (const effect of result.effects) perform(effect);
    for (const listener of listeners) listener();
  }

  /** The picture as stored, for the preview only: a file that cannot be read or decoded leaves the preview empty and never stops the panel. */
  async function decodeStoredPicture(blobKey: string): Promise<PixelPicture | null> {
    try {
      const file = await ports.store.readBlob(blobKey);
      return file === null ? null : await ports.codec.decodePng(file);
    } catch {
      return null;
    }
  }

  async function load(forEpoch: number, id: string): Promise<void> {
    ports.setPanelOpen(true);
    const settle = (event: ReauthorEvent): void => {
      if (forEpoch === epoch) dispatch(event);
    };
    try {
      const found = ports.readPicture(id);
      const mesh = ports.getMesh();
      if (found === undefined || mesh === null) return settle({ kind: 'Loaded', ok: false });
      const file = await ports.store.readBlob(found.recipe === undefined ? found.picture.blobKey : found.recipe.baseBlobKey);
      if (file === null) return settle({ kind: 'Loaded', ok: false });
      const base = await ports.codec.decodePng(file);
      const isHeight = found.recipe?.baseKind === 'height';
      if (isHeight && !isGreyHeight(base, found.picture.width)) return settle({ kind: 'Loaded', ok: false }); // R14: not a height this app wrote
      if (isHeight && !(await heightRunner.load(forEpoch, base, mesh))) return settle({ kind: 'Loaded', ok: false });
      const preview = found.recipe === undefined ? base : await decodeStoredPicture(found.picture.blobKey);
      loaded = { pictureId: id, kind: isHeight ? 'height' : 'normal', loadId: forEpoch, base: isHeight ? null : base, baseFile: found.recipe === undefined ? file : null, mesh, hasRecipe: found.recipe !== undefined, shown: null, preview };
      settle({ kind: 'Loaded', ok: true, params: found.recipe === undefined ? ADOPTED_PARAMS : found.recipe.params });
    } catch {
      settle({ kind: 'Loaded', ok: false });
    }
  }

  function startWrite(params: ReauthorParams): void {
    const panel = loaded;
    if (panel === null || panel.shown === null) return dispatch({ kind: 'SaveFailed' });
    const forEpoch = epoch;
    void writeNormalEdit({
      saveNormalEdit: ports.store.saveNormalEdit,
      encodePng: ports.codec.encodePng,
      pictureId: panel.pictureId,
      pixels: panel.shown,
      params,
      base: panel.hasRecipe ? undefined : (panel.baseFile ?? undefined),
    }).then((outcome) => {
      if (forEpoch !== epoch) return; // the panel was released meanwhile (I12)
      if (outcome === 'done') {
        panel.hasRecipe = true;
        panel.baseFile = null;
        dispatch({ kind: 'SaveDone', written: params });
      } else {
        dispatch(outcome === 'gone' ? { kind: 'Discard', reason: 'deleted' } : { kind: 'SaveFailed' });
      }
    });
  }

  function perform(effect: ReauthorEffect): void {
    switch (effect.kind) {
      case 'load':
        epoch += 1;
        opening = load(epoch, pictureId!);
        break;
      case 'post':
        if (loaded === null) break;
        if (loaded.kind === 'height') heightRunner.post(effect.jobId, loaded.loadId, effect.params);
        else runner.post({ kind: 'reauthor', jobId: effect.jobId, base: loaded.base!, mesh: loaded.mesh, params: effect.params });
        break;
      case 'showPixels':
        if (loaded !== null && latestResult !== null) {
          loaded.shown = latestResult.pixels;
          loaded.preview = latestResult.pixels;
          ports.viewport.showNormalPixels(loaded.pictureId, latestResult.pixels);
        }
        break;
      case 'arm':
        scheduler.arm();
        break;
      case 'cancelTimer':
        scheduler.cancel();
        break;
      case 'write':
        startWrite(effect.params);
        break;
      case 'abortWorker':
        runner.abort();
        heightRunner.abort();
        break;
      case 'resync':
        if (pictureId !== null) ports.viewport.resyncNormalPicture(pictureId);
        break;
      case 'release':
        epoch += 1; // answers of work still in flight are ignored from here on
        runner.abort();
        heightRunner.abort(); // frees the height picture's cache with its worker (normal-height-edit R15, R16)
        scheduler.cancel();
        loaded = null;
        latestResult = null;
        ports.setPanelOpen(false);
        resolveWaiters();
        break;
      case 'resolveFlush':
        resolveWaiters();
        break;
      case 'notify':
        ports.notify(effect.message);
        break;
    }
  }

  const waitForSettled = (event: ReauthorEvent): Promise<void> =>
    new Promise<void>((resolve) => {
      waiters.push(resolve);
      dispatch(event);
      if (state.phase !== 'open') resolveWaiters(); // closed, or still loading: nothing to wait for
    });

  return {
    getState: () => state,
    getPreview: () => loaded?.preview ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async open(id) {
      const wasClosed = state.phase === 'closed';
      const allowed = decideRowEnter(ports.enterContext(id)).enabled;
      if (wasClosed && allowed) pictureId = id;
      dispatch({ kind: 'Open', allowed });
      await opening;
    },
    drag: (values) => dispatch({ kind: 'Drag', values }),
    release: (values) => dispatch({ kind: 'Release', values }),
    reset: () => dispatch({ kind: 'Reset' }),
    close() {
      if (state.phase === 'closed') return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
        dispatch({ kind: 'Close' });
        if (state.phase === 'closed') resolveWaiters();
      });
    },
    flush() {
      return state.phase === 'closed' ? Promise.resolve() : waitForSettled({ kind: 'Flush' });
    },
    discard: (reason) => dispatch({ kind: 'Discard', reason }),
  };
}

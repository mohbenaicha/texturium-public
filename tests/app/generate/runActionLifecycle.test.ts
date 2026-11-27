// The run lifecycle the five run actions share, one table over all five (generate R25 and the specs that follow it).
// Observable only: the panel state, the run log records, the session, and what the action resolves with.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCustomAction } from '../../../src/app/generate/runCustomAction';
import { runMaskAction } from '../../../src/app/generate/runMaskAction';
import { runMaskCustomAction } from '../../../src/app/generate/runMaskCustomAction';
import { runNormalAction } from '../../../src/app/generate/runNormalAction';
import { runGenerateAction } from '../../../src/app/generateAction';
import { createGenerateStore, KNOWN_MODELS, type CustomPlanRecord, type RunError, type SheetSettings } from '../../../src/generation';
import { createRunLogStore, type RunLogRecord } from '../../../src/generation/runLogStore';
import { MATERIALS } from './maskRunFakes';

afterEach(() => void vi.useRealTimers());

const SAVED_NOT_OPENED = 'The set is saved. Open it from the Projections tab.';
const serverError: RunError = { category: 'server', retryable: true, message: 'The provider failed.', details: 'HTTP 500' };
const abortedError: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };
const SET = { id: 'set-1' } as never;

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const NANO: SheetSettings = { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: null };
const CUSTOM_PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: SUNBURST }, { cameras: [1, 3], settings: SUNBURST }], aux: null };
const MASK_PLAN: CustomPlanRecord = { sheets: [{ cameras: [0, 1], settings: NANO }, { cameras: [2], settings: NANO }], aux: null };

type Panel = ReturnType<typeof createGenerateStore>;
/* eslint-disable @typescript-eslint/no-explicit-any -- one table over five flows with different callback and outcome types */
type Flow = (inputs: any, deps: any) => Promise<any>;

const picture = (text: string) => ({ blob: new Blob([text]), mimeType: 'image/png' });
const component = { name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' };

interface Kind {
  name: string;
  spec: string; // the requirement that says how this kind's run ends
  action: (projectId: string, deps: any) => Promise<any>;
  prepare: (panel: Panel) => void;
  success: (session: unknown) => unknown;
  failure: (error: RunError, failedSheets: number[]) => unknown;
  emit: (deps: any) => void; // everything a flow can report for the run's row
  emitted: string[]; // the row parts a live run keeps of `emit`
  keptWhenDropped: string[]; // the row parts still written when Cancel (or leaving) came before `emit`
  keptWhenLatePreview: string[]; // the row parts left when Cancel came after `emit` but before the previews were ready
  shownFailedSheets: number[]; // what the panel gets of a failure that names sheet 2 and kept no image
  extraDeps: object;
}

const albedoOutcomes = {
  success: (session: unknown) => ({ ok: true, value: { set: SET, session, enhancedPrompt: 'e', droppedAuxIds: [] } }),
};

const KINDS: Kind[] = [
  {
    name: 'albedo', spec: 'generate R25', action: runGenerateAction,
    prepare: (panel) => void panel,
    success: albedoOutcomes.success,
    failure: (error) => ({ ok: false, error, step: 'generate', checkpoint: { enhancedPrompt: 'kept' } }),
    emit: (deps) => {
      deps.onEnhancedPrompt('enhanced');
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onImageReturned(picture('image'));
    },
    emitted: ['atlas', 'enhancedPrompt', 'image'],
    keptWhenDropped: ['atlas', 'enhancedPrompt', 'image'],
    keptWhenLatePreview: ['atlas', 'enhancedPrompt', 'image'],
    shownFailedSheets: [],
    extraDeps: {},
  },
  {
    name: 'albedo custom', spec: 'custom R18', action: runCustomAction,
    prepare: (panel) => {
      panel.getState().setMode('custom');
      panel.getState().confirmCustomPlan(CUSTOM_PLAN);
    },
    success: (session) => ({ ok: true, value: { set: SET, session, enhancedPrompt: 'e' } }),
    failure: (error, failedSheets) => ({ ok: false, error, step: 'generate', checkpoint: { sheets: [{}, {}] }, failedSheets }),
    emit: (deps) => {
      deps.onEnhancedPrompt('enhanced');
      deps.onSheetCaptured(0, new Blob(['snapshot']));
      deps.onSheetReturned(0, picture('image'));
    },
    emitted: ['enhancedPrompt', 'sheetImage', 'sheetSnapshot'],
    keptWhenDropped: [],
    keptWhenLatePreview: ['enhancedPrompt'],
    shownFailedSheets: [2],
    extraDeps: { runDeps: { models: { listCanvases: () => [], sizeOf: () => 1024 }, now: () => new Date(1000) } },
  },
  {
    name: 'masks', spec: 'mask-generation R13', action: runMaskAction,
    prepare: (panel) => panel.getState().setChannel('metal-rough'),
    success: (session) => ({ ok: true, value: { set: SET, session } }),
    failure: (error) => ({ ok: false, error, step: 'generate', checkpoint: { components: [] } }),
    emit: (deps) => {
      deps.onSheetCaptured(new Blob(['sheet']));
      deps.onComponents([component]);
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onImageReturned(picture('image'));
    },
    emitted: ['atlas', 'components', 'image', 'maskSheet'],
    keptWhenDropped: [],
    keptWhenLatePreview: ['components'],
    shownFailedSheets: [],
    extraDeps: {},
  },
  {
    name: 'masks custom', spec: 'mask-generation R22', action: runMaskCustomAction,
    prepare: (panel) => {
      panel.getState().setChannel('metal-rough');
      panel.getState().setMode('custom');
      panel.getState().confirmCustomPlan(MASK_PLAN);
    },
    success: (session) => ({ ok: true, value: { set: SET, session } }),
    failure: (error, failedSheets) => ({ ok: false, error, step: 'generate', checkpoint: { sheets: [{}, {}] }, failedSheets }),
    emit: (deps) => {
      deps.onLabelledSheet(new Blob(['sheet']));
      deps.onComponents([component]);
      deps.onSheetCaptured(0, new Blob(['snapshot']));
      deps.onSheetReturned(0, picture('image'));
    },
    emitted: ['components', 'maskSheet', 'sheetImage', 'sheetSnapshot'],
    keptWhenDropped: [],
    keptWhenLatePreview: ['components'],
    shownFailedSheets: [],
    extraDeps: {},
  },
  {
    name: 'normal', spec: 'normal-map R11', action: runNormalAction,
    prepare: (panel) => {
      panel.getState().selectModel('openai', 'gpt-image-2.5-sunburst');
      panel.getState().setChannel('normal');
    },
    success: () => ({ ok: true, value: { pictureId: 'n1', applied: true } }),
    failure: (error) => ({ ok: false, error }),
    emit: (deps) => {
      deps.onSourceRead(new Blob(['sheet']));
      deps.onImageReturned(picture('height'));
      deps.onNormalMade(new Blob(['normal']));
    },
    emitted: ['atlas', 'image', 'normalMade'],
    keptWhenDropped: [],
    keptWhenLatePreview: [],
    shownFailedSheets: [],
    extraDeps: {},
  },
];

function partsOf(row: RunLogRecord): string[] {
  const present: [string, unknown][] = [
    ['atlas', row.atlas],
    ['enhancedPrompt', row.enhancedPrompt],
    ['image', row.imagePreview],
    ['sheetSnapshot', row.sheets.some((sheet) => sheet.snapshot !== null)],
    ['sheetImage', row.sheets.some((sheet) => sheet.image !== null)],
    ['maskSheet', row.masks?.sheet],
    ['components', (row.masks?.components.length ?? 0) > 0],
    ['normalMade', row.normal?.made],
  ];
  return present.filter(([, value]) => Boolean(value)).map(([name]) => name).sort();
}

function setup(kind: Kind, flow: (kindDeps: any) => unknown, patch: Record<string, unknown> = {}) {
  const panel = createGenerateStore();
  const state = panel.getState();
  state.setMaxTextureSize(8192);
  state.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] });
  state.setHasKey('gemini', true);
  state.setHasKey('openai', true);
  state.selectModel('gemini', 'gemini-nano-banana-2.1');
  state.setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  state.setPrompt('a worn chest');
  kind.prepare(panel);
  const logStore = createRunLogStore();
  const session = { dispose: vi.fn() };
  const run = vi.fn<Flow>(async (_inputs, deps) => flow(deps));
  const enterGenerated = vi.fn(() => true);
  const onPicturesChanged = vi.fn();
  const deps: any = {
    panel,
    run,
    runDeps: { now: () => new Date(1000) },
    materials: MATERIALS,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    log: logStore.getState(),
    makePreview: async (blob: Blob) => blob,
    loadImageSizes: async () => ({ enhancerImageMaxPx: 1024, referenceImageMaxPx: null }),
    onPicturesChanged,
    now: () => 1000,
    ...kind.extraDeps,
    ...patch,
  };
  const rows = () => logStore.getState().records;
  const start = (more: object = {}) => kind.action('p1', { ...deps, ...more });
  return { panel, logStore, rows, session, run, enterGenerated, onPicturesChanged, deps, start };
}

describe.each(KINDS)('run lifecycle: $name', (kind) => {
  it(`generate R25 ${kind.spec} the row and the panel are both running when the run is called`, async () => {
    let seen: unknown;
    const h = setup(kind, () => {
      seen = { panel: h.panel.getState().status, rows: h.rows().map((row) => [row.projectId, row.outcome, row.startedAt]) };
      return kind.success(h.session);
    });
    await h.start();
    expect(seen).toEqual({ panel: 'running', rows: [['p1', 'running', 1000]] });
  });

  it(`generate R19 R25 ${kind.spec} on success the row is done and the panel idle before the result is handed on`, async () => {
    const h = setup(kind, () => kind.success(h.session));
    const seen: unknown[] = [];
    const record = () => void seen.push({ row: h.rows()[0]!.outcome, panel: h.panel.getState().status, notice: h.panel.getState().notice });
    h.enterGenerated.mockImplementation(() => {
      record();
      return true;
    });
    h.onPicturesChanged.mockImplementation(() => void seen.push({ row: h.rows()[0]!.outcome }));
    expect(await h.start()).toBeNull();
    // a normal run hands on nothing to open: it only says the pictures changed, once the row has ended
    expect(seen).toEqual(kind.name === 'normal' ? [{ row: 'done' }] : [{ row: 'done', panel: 'idle', notice: null }]);
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null });
  });

  it(`generate R25 ${kind.spec} an unexpected throw ends the row as failed, fails the panel as not retryable and resolves with no Retry`, async () => {
    const h = setup(kind, () => {
      throw new Error('x');
    });
    expect(await h.start()).toBeNull();
    expect(h.rows()[0]).toMatchObject({ outcome: 'failed', errorMessage: 'x' });
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: { category: 'engine', retryable: false, message: 'x' }, failedSheets: [] });
  });

  it(`generate R25 ${kind.spec} a throw that is not an Error is named as an unexpected failure`, async () => {
    const h = setup(kind, () => Promise.reject('x'));
    expect(await h.start()).toBeNull();
    expect(h.rows()[0]).toMatchObject({ outcome: 'failed', errorMessage: 'The run failed unexpectedly.' });
  });

  it(`generate R10 R25 ${kind.spec} an aborted result makes the row cancelled and the panel idle, with no notice and no Retry`, async () => {
    const h = setup(kind, () => kind.failure(abortedError, []));
    expect(await h.start()).toBeNull();
    expect(h.rows()[0]).toMatchObject({ outcome: 'cancelled', errorMessage: null });
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null });
    expect(h.enterGenerated).not.toHaveBeenCalled();
    expect(h.onPicturesChanged).not.toHaveBeenCalled();
  });

  it(`generate R9 R25 ${kind.spec} a failure keeps the error on the row and the panel, and Retry continues that one row with the checkpoint`, async () => {
    const failure = kind.failure(serverError, [2]) as { checkpoint?: unknown };
    let answer: unknown = failure;
    const h = setup(kind, () => answer);
    const retry = await h.start();
    const rowId = h.rows()[0]!.id;
    expect(retry).toMatchObject({ logId: rowId });
    expect(h.rows()[0]).toMatchObject({ outcome: 'failed', errorMessage: 'The provider failed.', errorDetails: 'HTTP 500' });
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: serverError, failedSheets: kind.shownFailedSheets });

    answer = kind.success(h.session);
    expect(await h.start({ resume: retry })).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(2);
    expect(h.run.mock.calls[1]![0].resume).toBe(failure.checkpoint); // normal has none: the call is made again
    expect(h.rows().map((row) => [row.id, row.outcome, row.errorMessage])).toEqual([[rowId, 'done', null]]);
  });

  it(`generate R19 ${kind.spec} a refused Retry runs nothing, writes no row and keeps the same Retry state`, async () => {
    const h = setup(kind, () => kind.success(h.session));
    h.panel.getState().setHasKey('gemini', false);
    h.panel.getState().setHasKey('openai', false);
    const resume = { checkpoint: { sheets: [] }, logId: 'row-1', failedSheets: [] };
    expect(await h.start({ resume })).toBe(resume);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.rows()).toHaveLength(0);
    expect(h.panel.getState().status).toBe('idle');
  });

  it(`generate R19 ${kind.spec} a success that arrives after the project was left ends the row and writes nothing to the panel`, async () => {
    let current = true;
    const h = setup(kind, (deps) => {
      current = false;
      deps.report('validate', 0.5);
      return kind.success(h.session);
    }, { isCurrentRun: () => current });
    expect(await h.start()).toBeNull();
    expect(h.rows()[0]!.outcome).toBe('done');
    expect(h.panel.getState()).toMatchObject({ status: 'running', step: 'capture', fraction: 0, notice: null });
    expect(h.enterGenerated).not.toHaveBeenCalled();
    // a normal run has no session; its stored picture is read again even though nobody is looking
    expect(h.session.dispose).toHaveBeenCalledTimes(kind.name === 'normal' ? 0 : 1);
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(kind.name === 'normal' ? 1 : 0);
  });

  it(`generate R19 ${kind.spec} a failure that arrives after the project was left ends the row, leaves the panel and offers no Retry`, async () => {
    let current = true;
    const h = setup(kind, () => {
      current = false;
      return kind.failure(serverError, [2]);
    }, { isCurrentRun: () => current });
    expect(await h.start()).toBeNull();
    expect(h.rows()[0]!.outcome).toBe('failed');
    expect(h.panel.getState()).toMatchObject({ status: 'running', error: null, failedSheets: [] });
  });

  it(`generate R25 ${kind.spec} a live run keeps every part it reports on its row`, async () => {
    const h = setup(kind, (deps) => {
      kind.emit(deps);
      return kind.success(h.session);
    });
    await h.start();
    expect(partsOf(h.rows()[0]!)).toEqual(kind.emitted);
  });

  it(`generate R25 ${kind.spec} what is reported after Cancel reaches the row only where this kind keeps it`, async () => {
    const abort = new AbortController();
    const h = setup(kind, (deps) => {
      abort.abort();
      kind.emit(deps);
      return kind.failure(abortedError, []);
    }, { signal: abort.signal });
    await h.start();
    expect(partsOf(h.rows()[0]!)).toEqual(kind.keptWhenDropped);
  });

  it(`generate R25 ${kind.spec} a preview that becomes ready after Cancel reaches the row only where this kind keeps it`, async () => {
    const abort = new AbortController();
    const h = setup(kind, (deps) => {
      kind.emit(deps);
      abort.abort(); // the previews are still being made
      return kind.failure(abortedError, []);
    }, { signal: abort.signal });
    await h.start();
    expect(partsOf(h.rows()[0]!)).toEqual(kind.keptWhenLatePreview);
  });

  it(`generate R19 R25 ${kind.spec} what is reported after the project was left reaches the row only where this kind keeps it`, async () => {
    let current = true;
    const h = setup(kind, (deps) => {
      current = false;
      kind.emit(deps);
      return kind.failure(serverError, []);
    }, { isCurrentRun: () => current });
    await h.start();
    expect(partsOf(h.rows()[0]!)).toEqual(kind.keptWhenDropped);
  });

  it(`generate R25 ${kind.spec} the end of a run waits 5 s for a preview, then ends the row, and a later preview changes nothing`, async () => {
    vi.useFakeTimers();
    const release: (() => void)[] = [];
    const makePreview = (blob: Blob) => new Promise<Blob>((resolve) => void release.push(() => resolve(blob)));
    const h = setup(kind, (deps) => {
      kind.emit(deps);
      return kind.failure(serverError, []);
    }, { makePreview });
    let ended = false;
    const done = h.start().then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(4999);
    expect(release.length).toBeGreaterThan(0);
    expect([ended, h.rows()[0]!.outcome, h.panel.getState().status]).toEqual([false, 'running', 'running']);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect([h.rows()[0]!.outcome, h.panel.getState().status]).toEqual(['failed', 'failed']);
    const before = h.rows()[0];
    release.forEach((resolve) => resolve());
    await vi.advanceTimersByTimeAsync(0);
    expect(h.rows()[0]).toBe(before);
  });
});

describe.each(KINDS.filter((kind) => kind.name !== 'normal'))('run lifecycle, a set to open: $name', (kind) => {
  it(`generate R19 ${kind.spec} a saved set the host cannot open gives the notice, no error and no Retry`, async () => {
    const h = setup(kind, () => kind.success(h.session));
    h.enterGenerated.mockReturnValue(false);
    expect(await h.start()).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: SAVED_NOT_OPENED });
    expect(h.enterGenerated).toHaveBeenCalledWith(SET, h.session);
  });
});

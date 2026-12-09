import { describe, expect, it, vi } from 'vitest';
import { runCustomAction, type CustomActionDeps } from '../../../src/app/generate/runCustomAction';
import type { CustomCheckpoint, CustomGenerateDeps, CustomGenerateInputs, CustomOutcome } from '../../../src/app/generate/customTypes';
import { createGenerateStore, describeGenerateAvailability, KNOWN_MODELS } from '../../../src/generation';
import type { CustomPlanRecord, GeneratedImage, RunError, SheetSettings } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: SUNBURST }, { cameras: [1, 3], settings: SUNBURST }], aux: { settings: SUNBURST } };
const SET = { id: 'set-1' } as never;
const failed: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };
const aborted: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };
const checkpoint: CustomCheckpoint = { sheets: [{}, {}, {}], enhancedPrompt: 'enhanced' };
const usedResume = {
  checkpoint: { ...checkpoint, used: { plan: PLAN, prompt: 'weathered bronze', channel: 'albedo', atlasRender: 'grey', tileBorder: true, references: [], enhancerImageMaxPx: 1024, referenceImageMaxPx: null } } satisfies CustomCheckpoint,
  logId: 'row-1',
  failedSheets: [1],
};
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
};

function readyPanel() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] });
  s.setSceneState({ hasModel: true, hasUvs: true });
  s.setHasKey('openai', true);
  s.setHasKey('gemini', true);
  s.selectModel('openai', 'gpt-image-2.5-sunburst');
  s.setMode('custom');
  s.confirmCustomPlan(PLAN);
  s.setPrompt('weathered bronze');
  return panel;
}

type Run = (inputs: CustomGenerateInputs, deps: CustomGenerateDeps) => Promise<CustomOutcome>;

function setup(outcome: CustomOutcome | Run, patch: Partial<CustomActionDeps> = {}) {
  const panel = readyPanel();
  const session = { dispose: vi.fn() };
  const run = vi.fn<Run>(async (inputs, deps) => (typeof outcome === 'function' ? outcome(inputs, deps) : outcome));
  const enterGenerated = vi.fn<CustomActionDeps['enterGenerated']>(() => true);
  const runLog = createRunLogStore();
  const makePreview = vi.fn(async (blob: Blob) => new Blob([`preview of ${blob.size}`]));
  const deps: CustomActionDeps = {
    panel,
    run,
    runDeps: { models: { listCanvases: () => [], sizeOf: () => 1024 }, now: () => new Date(5000) } as never,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    log: runLog.getState(),
    makePreview,
    loadImageSizes: async () => ({ enhancerImageMaxPx: 1024, referenceImageMaxPx: null }),
    ...patch,
  };
  return { panel, session, run, enterGenerated, deps, runLog, makePreview };
}
const rows = (h: { runLog: ReturnType<typeof createRunLogStore> }) => h.runLog.getState().records;
const success = (session: unknown): CustomOutcome => ({ ok: true, value: { set: SET, session: session as never, enhancedPrompt: 'enhanced' } });
const failure = (error: RunError, failedSheets: number[] = [1]): CustomOutcome => ({ ok: false, error, step: 'generate', checkpoint, failedSheets });
const returnedImage = (text: string): GeneratedImage => ({ blob: new Blob([text]), mimeType: 'image/png' }) as never;

describe('runCustomAction: start (custom R1, R13)', () => {
  it('custom R1 a blocked panel starts nothing and writes no row', async () => {
    const h = setup(success({}));
    h.panel.getState().confirmCustomPlan({ sheets: [], aux: null });
    expect(await runCustomAction('p1', h.deps)).toBeNull();
    expect(h.run).not.toHaveBeenCalled();
    expect(rows(h)).toHaveLength(0);
  });

  it('custom R13 runs with the plan, prompt and sizes of the panel, opens a Custom row and puts the panel in the running state', async () => {
    const h = setup(async () => {
      expect(h.panel.getState().status).toBe('running');
      return success({});
    });
    await runCustomAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ projectId: 'p1', prompt: 'weathered bronze', plan: PLAN, enhancerImageMaxPx: 1024 });
    expect(rows(h)[0]).toMatchObject({ projectId: 'p1', modelLabel: 'Custom (3 images)', prompt: 'weathered bronze', outcome: 'done' });
  });
});

describe('runCustomAction: while it runs (custom R27, generate R25)', () => {
  it('generate R25 progress goes to the panel; the enhanced prompt to the row; the enhancer snapshot to the panel', async () => {
    const snapshot = { key: { fingerprint: 'f' } } as never;
    const h = setup(async (_inputs, deps) => {
      deps.report('generate', 0.5);
      expect(h.panel.getState()).toMatchObject({ step: 'generate', fraction: 0.5 });
      deps.onEnhancedPrompt('A bronze statue.');
      deps.onEnhancerSnapshot(snapshot);
      return success({});
    });
    await runCustomAction('p1', h.deps);
    expect(rows(h)[0]?.enhancedPrompt).toBe('A bronze statue.');
    expect(h.panel.getState().enhancerSnapshot).toBe(snapshot);
  });

  it('custom R27 each captured sheet and each returned image becomes a small picture on the row, captioned by the sheet\'s cameras', async () => {
    const h = setup(async (_inputs, deps) => {
      deps.onSheetCaptured(0, new Blob(['s0']));
      deps.onSheetCaptured(1, new Blob(['s1']));
      deps.onSheetCaptured(2, new Blob(['s2']));
      deps.onSheetReturned(1, returnedImage('i1'));
      return success({});
    });
    await runCustomAction('p1', h.deps);
    const sheets = rows(h)[0]!.sheets;
    expect(sheets.map((sheet) => sheet.label)).toEqual(['Front', 'Right, Left', 'Auxiliary']);
    expect(sheets.map((sheet) => sheet.snapshot !== null)).toEqual([true, true, true]);
    expect(sheets.map((sheet) => sheet.image !== null)).toEqual([false, true, false]);
  });

  it('custom R18 an enhancer answer, an enhancer snapshot, a snapshot picture or an image that arrives after Cancel is kept nowhere', async () => {
    const controller = new AbortController();
    const h = setup(
      async (_inputs, deps) => {
        controller.abort();
        deps.onEnhancedPrompt('late text');
        deps.onEnhancerSnapshot({ key: {} } as never);
        deps.onSheetCaptured(0, new Blob(['late snapshot']));
        deps.onSheetReturned(0, returnedImage('late image'));
        return failure(aborted);
      },
      { signal: controller.signal },
    );
    await runCustomAction('p1', h.deps);
    expect(rows(h)[0]?.enhancedPrompt).toBeNull();
    expect(h.panel.getState().enhancerSnapshot).toBeNull();
    expect(rows(h)[0]?.sheets.filter((sheet) => sheet.snapshot !== null || sheet.image !== null)).toHaveLength(0);
  });

  it('custom R18 an enhancer answer and a snapshot picture of a replaced run are kept nowhere', async () => {
    let current = true;
    const h = setup(
      async (_inputs, deps) => {
        current = false;
        deps.onEnhancedPrompt('late text');
        deps.onSheetCaptured(0, new Blob(['late snapshot']));
        return failure(failed);
      },
      { isCurrentRun: () => current },
    );
    await runCustomAction('p1', h.deps);
    expect(rows(h)[0]?.enhancedPrompt).toBeNull();
    expect(rows(h)[0]?.sheets.filter((sheet) => sheet.snapshot !== null)).toHaveLength(0);
  });

  it('custom R18 a picture, progress or snapshot that arrives after the run was replaced is dropped', async () => {
    let current = true;
    const h = setup(
      async (_inputs, deps) => {
        current = false;
        deps.report('generate', 0.9);
        deps.onEnhancerSnapshot({ key: {} } as never);
        deps.onSheetReturned(0, returnedImage('late'));
        return failure(failed);
      },
      { isCurrentRun: () => current },
    );
    await runCustomAction('p1', h.deps);
    expect(h.panel.getState().enhancerSnapshot).toBeNull();
    expect(h.panel.getState().fraction).not.toBe(0.9);
    expect(rows(h)[0]?.sheets.filter((sheet) => sheet.image !== null)).toHaveLength(0);
  });
});

describe('runCustomAction: the end (custom R20, R18, R29)', () => {
  it('custom R20 a kept set is entered, the row is done and the panel is idle', async () => {
    const h = setup(success({}));
    expect(await runCustomAction('p1', h.deps)).toBeNull();
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
    expect(h.panel.getState().status).toBe('idle');
    expect(rows(h)[0]?.outcome).toBe('done');
  });

  it('custom R20 a set the host refused is saved and the panel says so', async () => {
    const h = setup(success({}));
    h.enterGenerated.mockReturnValue(false);
    await runCustomAction('p1', h.deps);
    expect(h.panel.getState().notice).toBe('The set is saved. Open it from the Projections tab.');
  });

  it('custom R18 a failure fails the panel with the failed images, ends the row and returns what Retry needs', async () => {
    const h = setup(failure(failed, [2, 1]));
    const kept = await runCustomAction('p1', h.deps);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: failed, failedSheets: [2, 1] });
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', errorMessage: 'The provider failed.' });
    expect(kept).toEqual({ checkpoint, logId: rows(h)[0]?.id, failedSheets: [2, 1] });
  });

  it('custom R16 Cancel clears the panel, marks the row cancelled and keeps nothing to retry', async () => {
    const h = setup(failure(aborted, [1]));
    expect(await runCustomAction('p1', h.deps)).toBeNull();
    expect(h.panel.getState().status).toBe('idle');
    expect(rows(h)[0]?.outcome).toBe('cancelled');
  });

  it('custom R18 a run that throws ends the row and fails the panel without rejecting', async () => {
    const h = setup(async () => {
      throw new Error('boom');
    });
    expect(await runCustomAction('p1', h.deps)).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: { message: 'boom' } });
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', errorMessage: 'boom' });
  });

  it('custom R18 a run of a visit that was left writes only to its row and disposes the session it built', async () => {
    const h = setup(success({}), { isCurrentRun: () => false });
    const session = { dispose: vi.fn() };
    h.run.mockResolvedValue(success(session));
    expect(await runCustomAction('p1', h.deps)).toBeNull();
    expect(session.dispose).toHaveBeenCalledTimes(1);
    expect(h.enterGenerated).not.toHaveBeenCalled();
    expect(rows(h)[0]?.outcome).toBe('done');
    expect(h.panel.getState().status).toBe('running');
  });
});

describe('runCustomAction: Retry and Keep without (custom R18, R29)', () => {
  const resume = { checkpoint, logId: 'row-1', failedSheets: [1] };

  it('custom R18 Retry continues the failed run\'s row and passes the checkpoint', async () => {
    const h = setup(success({}));
    const logId = h.runLog.getState().begin({ projectId: 'p1', modelLabel: 'Custom (3 images)', prompt: 'weathered bronze', startedAt: 1 });
    h.runLog.getState().finish(logId, 'failed', { message: 'x' });
    await runCustomAction('p1', { ...h.deps, resume: { ...resume, logId } });
    expect(rows(h)).toHaveLength(1);
    expect(h.run.mock.calls[0]?.[0].resume).toBe(checkpoint);
    expect(h.run.mock.calls[0]?.[0].keepWithout).toBeUndefined();
    expect(rows(h)[0]?.outcome).toBe('done');
  });

  it('custom R29 Keep without asks the run to keep the validated sheets and request nothing', async () => {
    const h = setup(success({}));
    await runCustomAction('p1', { ...h.deps, resume, keepWithout: true });
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ resume: checkpoint, keepWithout: true });
  });

  it('custom R18 a Retry that fails again returns the new checkpoint; a blocked Retry returns the old one', async () => {
    const h = setup(failure(failed, [2]));
    const kept = await runCustomAction('p1', { ...h.deps, resume });
    expect(kept?.failedSheets).toEqual([2]);
    h.panel.getState().confirmCustomPlan({ sheets: [], aux: null });
    expect(await runCustomAction('p1', { ...h.deps, resume })).toBe(resume);
  });

  it('custom R18 a Retry that the panel does not allow any more says why instead of doing nothing', async () => {
    const h = setup(success({}));
    h.panel.getState().setHasKey('openai', false);
    const reason = describeGenerateAvailability(h.panel.getState()).reason;
    expect(reason).not.toBeNull();
    expect(await runCustomAction('p1', { ...h.deps, resume })).toBe(resume);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.panel.getState().notice).toBe(reason);
  });

  it('custom R29 Keep without asks nothing from a provider: a removed key, a gone enhancer or an emptied plan do not stop it, and it runs on the failed run\'s plan', async () => {
    const h = setup(success({}));
    h.panel.getState().setHasKey('openai', false);
    h.panel.getState().setHasKey('gemini', false);
    h.panel.getState().setCatalog({ gemini: [], openai: KNOWN_MODELS.filter((model) => model.provider === 'openai' && model.role === 'image'), openrouter: [] });
    h.panel.getState().confirmCustomPlan({ sheets: [], aux: null });
    expect(await runCustomAction('p1', { ...h.deps, resume: usedResume, keepWithout: true })).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ keepWithout: true, plan: PLAN, enhancer: null });
    expect(h.panel.getState().notice).toBeNull();
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
  });

  it('custom R29 Keep without needs Custom mode and the failed run\'s checkpoint: outside Custom, or with no checkpoint, it does nothing and says why', async () => {
    const standard = setup(success({}));
    standard.panel.getState().setMode('standard');
    expect(await runCustomAction('p1', { ...standard.deps, resume: usedResume, keepWithout: true })).toBe(usedResume);
    expect(standard.run).not.toHaveBeenCalled();
    expect(standard.panel.getState().notice).not.toBeNull();

    const bare = setup(success({}));
    expect(await runCustomAction('p1', { ...bare.deps, keepWithout: true })).toBeNull();
    expect(bare.run).not.toHaveBeenCalled();
  });

  it('custom R18 two quick Generate clicks start one run: the second finds the panel already running after the sizes were read', async () => {
    const hold = deferred();
    const h = setup(async () => {
      await hold.promise;
      return success({});
    });
    const first = runCustomAction('p1', h.deps);
    const second = runCustomAction('p1', h.deps);
    expect(await second).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(rows(h)).toHaveLength(1);
    hold.release();
    await first;
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
  });

  it('custom R1 a blocked first start stays silent: its button is disabled and shows the reason itself', async () => {
    const h = setup(success({}));
    h.panel.getState().setHasKey('openai', false);
    await runCustomAction('p1', h.deps);
    expect(h.panel.getState().notice).toBeNull();
  });

  it('custom-cameras R21 the run log captions each image with the camera labels', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const h = setup(async (_inputs, deps) => {
      deps.onSheetCaptured(0, new Blob(['s0']));
      return success({});
    });
    h.panel.getState().confirmCustomPlan({ sheets: [{ ...PLAN.sheets[0]!, cameras: [0] }], aux: null, userCameras: [camera] });
    await runCustomAction('p1', h.deps);
    expect(rows(h)[0]!.sheets[0]!.label).toBe('Camera 1');
  });
});

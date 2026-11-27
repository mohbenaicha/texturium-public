// @vitest-environment jsdom
// Which run the Generate panel's handlers start, retry, keep and cancel, for all five (channel, mode) runs at once. Observed at the five flows.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createGenerateStore, KNOWN_MODELS, type CustomPlanRecord, type RunError, type SheetSettings } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const NANO: SheetSettings = { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: null };
const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0, 1, 2], settings: NANO }, { cameras: [3, 4, 5], settings: NANO }], aux: null };
const picture: PictureRecord = { id: 'a', channel: 'albedo', blobKey: 'pictures/a.png', width: 8, height: 8, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } };
const slot = (materialIndex: number): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel: 'albedo', pictureId: 'a' });
const SET = { id: 'set-1' } as never;
const serverError: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };

type Flow = 'albedo' | 'custom' | 'masks' | 'masksCustom' | 'normal';
type Channel = 'albedo' | 'metal-rough' | 'normal';

interface Call {
  flow: Flow;
  inputs: { resume?: unknown; keepWithout?: boolean };
  signal: AbortSignal;
  finish: (outcome: unknown) => void;
}

// One entry per run: the panel setting that selects it, a failure of it and a success of it.
const RUNS: { flow: Flow; spec: string; channel: Channel; mode: 'standard' | 'custom'; checkpoint: () => object | null; offersKeepWithout: boolean; needsViewport: boolean }[] = [
  { flow: 'albedo', spec: 'generate R9', channel: 'albedo', mode: 'standard', checkpoint: () => ({ enhancedPrompt: 'kept' }), offersKeepWithout: false, needsViewport: true },
  { flow: 'custom', spec: 'custom R18', channel: 'albedo', mode: 'custom', checkpoint: () => ({ sheets: [{}, {}] }), offersKeepWithout: true, needsViewport: true },
  { flow: 'masks', spec: 'mask-generation R11', channel: 'metal-rough', mode: 'standard', checkpoint: () => ({ components: [] }), offersKeepWithout: false, needsViewport: true },
  {
    flow: 'masksCustom', spec: 'mask-generation R22', channel: 'metal-rough', mode: 'custom',
    checkpoint: () => ({ sheets: [{ image: {}, captured: {} }, {}], describedBy: { provider: 'gemini', modelId: 'gemini-3.8-flash' }, used: { plan: PLAN, prompt: '', enhancerImageMaxPx: 1024 } }),
    offersKeepWithout: true, needsViewport: true,
  },
  { flow: 'normal', spec: 'normal-map R11', channel: 'normal', mode: 'standard', checkpoint: () => null, offersKeepWithout: false, needsViewport: false },
];
type Run = (typeof RUNS)[number];

const failureOf = (run: Run, checkpoint: object | null) => ({ ok: false, error: serverError, step: 'generate', ...(checkpoint === null ? {} : { checkpoint }), ...(run.offersKeepWithout ? { failedSheets: [1] } : {}) });
const successOf = (run: Run, session: unknown) => (run.flow === 'normal' ? { ok: true, value: { pictureId: 'n', applied: true } } : { ok: true, value: { set: SET, session, enhancedPrompt: 'e', droppedAuxIds: [] } });

function harness() {
  const panel = createGenerateStore();
  const state = panel.getState();
  state.setMaxTextureSize(8192);
  state.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  state.setHasKey('gemini', true);
  state.selectModel('gemini', 'gemini-nano-banana-2.1');
  state.setPrompt('a worn chest');
  const calls: Call[] = [];
  const flow = (name: Flow) =>
    vi.fn((inputs: Call['inputs'], deps: { signal: AbortSignal }) => new Promise<unknown>((finish) => void calls.push({ flow: name, inputs, signal: deps.signal, finish })));
  const previewAtlas = vi.fn(async () => ({ ok: true, value: new Blob(['atlas']) }));
  const previewMaskAtlas = vi.fn(async () => ({ ok: true, value: new Blob(['mask atlas']) }));
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const logStore = createRunLogStore();
  const onPicturesChanged = vi.fn();
  const options = {
    store: { loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS) },
    projectId: 'a',
    panel,
    backends: { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true },
    viewport: { renderer: {}, snapshotLook: vi.fn() },
    engineModel: { name: 'model' },
    project: { ...sampleProjectRecord(), mesh: { ...sampleProjectRecord().mesh, uvSource: 'file' }, pictures: [picture], slots: [slot(0), slot(1)] },
    materials: [{ index: 0, name: 'M0' }, { index: 1, name: 'M1' }],
    host,
    canWrite: true,
    reloadModel: vi.fn(async () => null),
    onPicturesChanged,
    runLog: logStore.getState(),
    deps: {
      run: flow('albedo'), runCustom: flow('custom'), runMask: flow('masks'), runMaskCustom: flow('masksCustom'), runNormal: flow('normal'),
      previewAtlas, previewMaskAtlas, maskMatching: {}, engine: {}, customEngine: {}, normalPixels: { readUvMesh: vi.fn(), work: {}, decodePicture: vi.fn(), encodePicture: vi.fn() },
      decodeImage: vi.fn(), scaleImage: vi.fn(), fingerprintImage: vi.fn(), waitForPaint: vi.fn(), makePreview: vi.fn(async (blob: Blob) => blob), newId: () => 'id', now: () => new Date(0),
    },
  } as unknown as GenerateHostOptions;
  const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: options });

  const choose = (run: Run) => {
    act(() => panel.getState().setChannel(run.channel));
    act(() => panel.getState().setMode(run.mode));
    if (run.mode === 'custom') act(() => panel.getState().confirmCustomPlan(PLAN));
  };
  const press = (button: 'onGenerate' | 'onRetry' | 'onKeepWithout' | 'onCancel') => act(() => hook.result.current[button]());
  // A press that should start a run: waits for the next flow call and gives it back.
  const starts = async (button: 'onGenerate' | 'onRetry' | 'onKeepWithout'): Promise<Call> => {
    const before = calls.length;
    press(button);
    await waitFor(() => expect(calls).toHaveLength(before + 1));
    return calls[before]!;
  };
  // A press that should start nothing: lets every pending step run first.
  const startsNothing = async (button: 'onRetry' | 'onKeepWithout') => {
    const before = calls.length;
    await act(async () => {
      hook.result.current[button]();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(calls).toHaveLength(before);
  };
  const finish = (call: Call, outcome: unknown) => act(async () => call.finish(outcome));
  const rerender = (patch: Partial<GenerateHostOptions>) => hook.rerender({ ...options, ...patch });
  return { panel, calls, hook, options, host, logStore, onPicturesChanged, previewAtlas, previewMaskAtlas, choose, press, starts, startsNothing, finish, rerender };
}

describe('useGenerateHost: which run Generate starts', () => {
  it.each(RUNS)('generate R19 channel $channel in $mode mode starts only the $flow flow', async (run) => {
    const h = harness();
    h.choose(run);
    const call = await h.starts('onGenerate');
    await h.finish(call, successOf(run, { dispose: vi.fn() }));
    expect(h.calls.map((each) => each.flow)).toEqual([run.flow]);
    expect(h.panel.getState().status).toBe('idle');
  });

  it('normal-map R7 custom R13 the normal channel starts the normal run even while custom mode is chosen', async () => {
    const h = harness();
    act(() => h.panel.getState().setMode('custom'));
    act(() => h.panel.getState().setChannel('normal'));
    expect((await h.starts('onGenerate')).flow).toBe('normal');
    expect(h.calls).toHaveLength(1);
  });
});

describe.each(RUNS)('useGenerateHost: Retry of the $flow run', (run) => {
  it(`${run.spec} generate R25 Retry runs the same flow again with the failed run's checkpoint, on the same row`, async () => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    const rowId = h.logStore.getState().records[0]!.id;
    const again = await h.starts('onRetry');
    expect(again.flow).toBe(run.flow);
    expect(again.inputs.resume).toBe(checkpoint ?? undefined);
    expect(again.inputs.keepWithout).toBeUndefined();
    expect(h.logStore.getState().records.map((record) => [record.id, record.outcome])).toEqual([[rowId, 'running']]);
  });

  it(`${run.spec} generate R19 a Retry that is refused starts nothing and keeps the checkpoint for the next one`, async () => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    act(() => h.panel.getState().setHasKey('gemini', false));
    await h.startsNothing('onRetry');
    act(() => h.panel.getState().setHasKey('gemini', true));
    const again = await h.starts('onRetry');
    expect(again.flow).toBe(run.flow);
    expect(again.inputs.resume).toBe(checkpoint ?? undefined);
  });

  it(`${run.spec} generate R19 Retry while ${run.needsViewport ? 'the viewport' : 'the material list'} is not there starts nothing, and resumes once it is back`, async () => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    h.rerender(run.needsViewport ? { viewport: null } : { materials: null });
    await h.startsNothing('onRetry');
    h.rerender({});
    const again = await h.starts('onRetry');
    expect(again.flow).toBe(run.flow);
    expect(again.inputs.resume).toBe(checkpoint ?? undefined);
  });

  it(`${run.spec} generate R10 Cancel aborts the open run`, async () => {
    const h = harness();
    h.choose(run);
    const call = await h.starts('onGenerate');
    expect(call.signal.aborted).toBe(false);
    h.press('onCancel');
    expect(call.signal.aborted).toBe(true);
  });

  it(`${run.spec} generate R10 Cancel aborts a retried run as well`, async () => {
    const h = harness();
    h.choose(run);
    await h.finish(await h.starts('onGenerate'), failureOf(run, run.checkpoint()));
    const again = await h.starts('onRetry');
    expect(again.signal.aborted).toBe(false);
    h.press('onCancel');
    expect(again.signal.aborted).toBe(true);
  });

  it(`${run.spec} generate R19 changing the project aborts the run, and its late success is neither opened nor written to the panel`, async () => {
    const h = harness();
    h.choose(run);
    const call = await h.starts('onGenerate');
    h.rerender({ projectId: 'b' });
    expect(call.signal.aborted).toBe(true);
    const session = { dispose: vi.fn() };
    const before = h.panel.getState().status;
    await h.finish(call, successOf(run, session));
    expect(h.host.enterGenerated).not.toHaveBeenCalled();
    expect(h.panel.getState().status).toBe(before);
    expect(session.dispose).toHaveBeenCalledTimes(run.flow === 'normal' ? 0 : 1);
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(run.flow === 'normal' ? 1 : 0);
    expect(h.logStore.getState().records[0]!.outcome).toBe('done');
  });

  it(`${run.spec} generate R19 a failed run of another project is not retried or kept`, async () => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    const rowId = h.logStore.getState().records[0]!.id;
    h.rerender({ projectId: 'b' });
    await act(async () => {
      h.hook.result.current.onKeepWithout();
      h.hook.result.current.onRetry();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // whatever Retry starts now, it neither resumes the other project's checkpoint nor continues its row
    expect(h.calls.slice(1).filter((call) => call.inputs.resume !== undefined || call.inputs.keepWithout === true)).toEqual([]);
    expect(h.logStore.getState().records.find((record) => record.id === rowId)!.outcome).toBe('failed');
  });

  it(`${run.flow === 'custom' ? 'custom R29' : run.spec} generate R19 Keep without ${run.offersKeepWithout ? 'runs the same flow with the checkpoint and keepWithout' : 'does nothing after this run fails'}`, async () => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    if (!run.offersKeepWithout) {
      await h.startsNothing('onKeepWithout');
      return;
    }
    const kept = await h.starts('onKeepWithout');
    expect(kept.flow).toBe(run.flow);
    expect(kept.inputs).toMatchObject({ keepWithout: true });
    expect(kept.inputs.resume).toBe(checkpoint);
    h.press('onCancel');
    expect(kept.signal.aborted).toBe(true);
  });
});

describe('useGenerateHost: the latest Generate decides what Retry repeats', () => {
  it('generate R19 after each run in turn fails, Retry repeats that run and no earlier one', async () => {
    const h = harness();
    for (const run of [...RUNS, RUNS[0]!]) {
      h.choose(run);
      await h.finish(await h.starts('onGenerate'), failureOf(run, run.checkpoint()));
      const checkpoint = run.checkpoint();
      const first = await h.starts('onRetry');
      expect(first.flow).toBe(run.flow);
      await h.finish(first, failureOf(run, checkpoint));
      const second = await h.starts('onRetry');
      expect(second.flow).toBe(run.flow);
      expect(second.inputs.resume).toBe(checkpoint ?? undefined);
      await h.finish(second, failureOf(run, checkpoint));
    }
  });

  it('generate R19 a failed mask run is forgotten by a Generate of albedo: Retry then repeats the albedo run', async () => {
    const h = harness();
    const masks = RUNS[2]!;
    const albedo = RUNS[0]!;
    h.choose(masks);
    await h.finish(await h.starts('onGenerate'), failureOf(masks, masks.checkpoint()));
    h.choose(albedo);
    const checkpoint = albedo.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(albedo, checkpoint));
    const again = await h.starts('onRetry');
    expect(again.flow).toBe('albedo');
    expect(again.inputs.resume).toBe(checkpoint);
  });
});

describe('useGenerateHost: which atlas the preview shows (generate R38, mask-generation R23)', () => {
  it.each(RUNS)('generate R38 mask-generation R23 channel $channel in $mode mode previews its own atlas, with no run and no log row', async (run) => {
    const h = harness();
    h.choose(run);
    let result: unknown;
    await act(async () => {
      result = await h.hook.result.current.onPreviewAtlas();
    });
    const mask = run.channel === 'metal-rough';
    expect(h.previewMaskAtlas).toHaveBeenCalledTimes(mask ? 1 : 0);
    expect(h.previewAtlas).toHaveBeenCalledTimes(mask ? 0 : 1);
    expect(result).toMatchObject({ ok: true });
    expect(h.calls).toHaveLength(0);
    expect(h.logStore.getState().records).toHaveLength(0);
  });
});

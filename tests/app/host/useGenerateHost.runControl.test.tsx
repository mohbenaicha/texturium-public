// @vitest-environment jsdom
// What each run needs before it starts, what Cancel and Retry hold across presses and visits, what is read when, and what each flow is handed.
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import { failureOf, harness, runOf, RUNS, successOf, type Flow } from './generateHostHarness';

afterEach(cleanup);

type Piece = 'viewport' | 'engineModel' | 'materials';
const PIECES: Piece[] = ['viewport', 'engineModel', 'materials'];
const NEEDS: Record<Flow, Piece[]> = { albedo: ['viewport', 'engineModel'], custom: ['viewport', 'engineModel'], masks: PIECES, masksCustom: PIECES, normal: ['materials'] };
const READINESS = RUNS.flatMap((run) => PIECES.map((piece) => ({ run, piece, flow: run.flow, needed: NEEDS[run.flow].includes(piece) })));

type Harness = ReturnType<typeof harness>;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const session = () => ({ dispose: vi.fn() });

// Makes every read of the image sizes wait until it is let through, so a press can be caught before its run reaches the flow.
function holdSettings(h: Harness): (() => void)[] {
  const waiting: (() => void)[] = [];
  vi.mocked(h.options.store.loadAppSettings).mockImplementation(() => new Promise((resolve) => void waiting.push(() => resolve(DEFAULT_APP_SETTINGS))));
  return waiting;
}

describe('useGenerateHost: what a run needs before it starts (generate R19)', () => {
  it.each(READINESS)('generate R19 a Retry of the $flow run without the $piece during an open run takes Cancel away only if the run does not need it (needed: $needed)', async ({ run, piece, needed }) => {
    const h = harness();
    h.choose(run);
    await h.finish(await h.starts('onGenerate'), failureOf(run, run.checkpoint()));
    const open = await h.starts('onRetry');
    h.rerender({ [piece]: null });
    await h.startsNothing('onRetry');
    h.press('onCancel');
    expect(open.signal.aborted).toBe(needed); // a run that is not ready claims no signal, so Cancel still reaches the open run
  });

  it('normal-map R7 R11 the normal Retry starts without a viewport', async () => {
    const h = harness();
    const normal = runOf('normal');
    h.choose(normal);
    await h.finish(await h.starts('onGenerate'), failureOf(normal, null));
    h.rerender({ viewport: null });
    expect((await h.starts('onRetry')).flow).toBe('normal');
  });

  it.each(RUNS.filter((run) => run.offersKeepWithout))('custom R29 mask-generation R22 Keep without of the $flow run while the viewport is not there starts nothing and works once it is back', async (run) => {
    const h = harness();
    h.choose(run);
    const checkpoint = run.checkpoint();
    await h.finish(await h.starts('onGenerate'), failureOf(run, checkpoint));
    h.rerender({ viewport: null });
    await h.startsNothing('onKeepWithout');
    h.rerender({});
    const kept = await h.starts('onKeepWithout');
    expect(kept.inputs).toMatchObject({ keepWithout: true });
    expect(kept.inputs.resume).toBe(checkpoint);
  });
});

describe('useGenerateHost: Cancel (generate R10, R19)', () => {
  it.each(RUNS)('generate R10 Cancel pressed in the same tick as Generate aborts the $flow run', async (run) => {
    const h = harness();
    h.choose(run);
    act(() => {
      h.hook.result.current.onGenerate();
      h.hook.result.current.onCancel();
    });
    await waitFor(() => expect(h.calls).toHaveLength(1));
    expect(h.calls[0]!.signal.aborted).toBe(true);
  });

  it.each(RUNS.filter((run) => run.flow !== 'normal'))('generate R19 a second Generate of the $flow run while the image sizes are read takes Cancel away from the first (known bug, kept)', async (run) => {
    const h = harness();
    h.choose(run);
    const waiting = holdSettings(h);
    h.press('onGenerate');
    h.press('onGenerate');
    expect(waiting).toHaveLength(2);
    await act(async () => {
      waiting[0]!();
      await tick();
      waiting[1]!();
      await tick();
    });
    expect(h.calls).toHaveLength(1);
    h.press('onCancel');
    expect(h.calls[0]!.signal.aborted).toBe(false);
  });

  it.each(RUNS)('generate R19 the late end of a $flow run of an earlier visit leaves Cancel with the run of this visit', async (run) => {
    const h = harness();
    h.choose(run);
    const old = await h.starts('onGenerate');
    h.rerender({ projectId: 'b' });
    act(() => h.panel.getState().clearRun());
    const before = h.calls.length;
    h.press('onGenerate');
    await waitFor(() => expect(h.calls).toHaveLength(before + 1));
    await h.finish(old, successOf(run, session()));
    h.press('onCancel');
    expect(h.calls[before]!.signal.aborted).toBe(true);
  });
});

describe('useGenerateHost: what Retry holds (generate R19)', () => {
  it.each(RUNS)('generate R19 the late success of a $flow run of an earlier visit does not forget the failure of this visit', async (run) => {
    const h = harness();
    h.choose(run);
    const old = await h.starts('onGenerate');
    h.rerender({ projectId: 'b' });
    act(() => h.panel.getState().clearRun());
    const checkpoint = run.checkpoint();
    const current = await h.starts('onGenerate');
    await h.finish(current, failureOf(run, checkpoint));
    await h.finish(old, successOf(run, session()));
    const again = await h.starts('onRetry');
    expect(again.flow).toBe(run.flow);
    expect(again.inputs.resume).toBe(checkpoint ?? undefined);
  });

  it('generate R19 Retry with no failed run starts the albedo run, whatever the channel (known oddity, kept)', async () => {
    const h = harness();
    h.choose(runOf('masks'));
    const call = await h.starts('onRetry');
    expect(call.flow).toBe('albedo');
    expect(call.inputs.resume).toBeUndefined();
  });

  it.each(RUNS)('generate R19 a successful Retry of the $flow run forgets the failure: the next Retry starts the albedo run with no checkpoint', async (run) => {
    const h = harness();
    h.choose(run);
    await h.finish(await h.starts('onGenerate'), failureOf(run, run.checkpoint()));
    await h.finish(await h.starts('onRetry'), successOf(run, session()));
    const next = await h.starts('onRetry');
    expect(next.flow).toBe('albedo');
    expect(next.inputs.resume).toBeUndefined();
  });
});

describe('useGenerateHost: what is read when (generate R19)', () => {
  it.each(RUNS.filter((run) => run.flow !== 'normal'))('generate R19 the set of a $flow run is entered through the host of the moment it succeeds', async (run) => {
    const h = harness();
    h.choose(run);
    const call = await h.starts('onGenerate');
    const later = { enterGenerated: vi.fn(() => true), open: null, busy: false };
    h.rerender({ host: later });
    await h.finish(call, successOf(run, session()));
    expect(later.enterGenerated).toHaveBeenCalledTimes(1);
    expect(h.host.enterGenerated).not.toHaveBeenCalled();
  });

  it('normal-map R10 the run log and the pictures-changed callback of a run are those it started with', async () => {
    const h = harness();
    const normal = runOf('normal');
    h.choose(normal);
    const call = await h.starts('onGenerate');
    const laterLog = createRunLogStore();
    const laterChanged = vi.fn();
    h.rerender({ runLog: laterLog.getState(), onPicturesChanged: laterChanged });
    await h.finish(call, successOf(normal, session()));
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(1);
    expect(laterChanged).not.toHaveBeenCalled();
    expect(h.logStore.getState().records[0]!.outcome).toBe('done');
    expect(laterLog.getState().records).toHaveLength(0);
  });

  it('generate R19 the six handlers stay the same functions across renders and projects', () => {
    const h = harness();
    const first = h.hook.result.current;
    h.rerender({ projectId: 'b', host: { enterGenerated: vi.fn(() => true), open: null, busy: true }, canWrite: false, viewport: null });
    for (const name of ['onGenerate', 'onRetry', 'onKeepWithout', 'onCancel', 'onGenerateUv', 'onPreviewAtlas'] as const) expect(h.hook.result.current[name], name).toBe(first[name]);
  });
});

describe('useGenerateHost: the atlas preview refuses (generate R38, mask-generation R23)', () => {
  const preview = async (h: Harness): Promise<unknown> => {
    let result: unknown;
    await act(async () => {
      result = await h.hook.result.current.onPreviewAtlas();
    });
    return result;
  };

  it('mask-generation R23 Metal-Roughness without the material list answers that the model is not ready', async () => {
    const h = harness();
    h.choose(runOf('masks'));
    h.rerender({ materials: null });
    expect(await preview(h)).toEqual({ ok: false, error: 'The model is not ready yet.' });
    expect(h.previewMaskAtlas).not.toHaveBeenCalled();
    expect(h.previewAtlas).not.toHaveBeenCalled();
  });

  it('generate R38 an atlas size the device cannot make is said so, before the material list is looked at', async () => {
    const h = harness();
    h.choose(runOf('masks'));
    act(() => h.panel.setState({ atlasKey: 'nope' as never }));
    h.rerender({ materials: null });
    expect(await preview(h)).toEqual({ ok: false, error: 'This device cannot make an atlas of that size.' });
    expect(h.previewMaskAtlas).not.toHaveBeenCalled();
  });

  it('generate R10 R38 a preview during a run leaves Cancel with the run', async () => {
    const h = harness();
    const call = await h.starts('onGenerate');
    await preview(h);
    h.press('onCancel');
    expect(call.signal.aborted).toBe(true);
  });
});

// The members each flow is handed, apart from the signal, the progress report and the callbacks its action adds.
const PROJECTION = ['createImageGenerator', 'createPromptEnhancer', 'decodeImage', 'engine', 'keys', 'model', 'newId', 'now', 'renderer', 'store', 'waitForPaint'];
const HANDED: Record<Flow, string[]> = {
  albedo: [...PROJECTION, 'fingerprintImage', 'scaleImage', 'snapshotLook'],
  custom: [...PROJECTION, 'fingerprintImage', 'models', 'scaleImage', 'snapshotLook'],
  masks: [...PROJECTION, 'ensureMasksPackage', 'matching', 'readModelAlbedo'],
  masksCustom: [...PROJECTION, 'ensureMasksPackage', 'matching', 'models', 'readModelAlbedo'],
  normal: ['createImageGenerator', 'engine', 'keys', 'pixels', 'readModelAlbedo', 'store'],
};
const FLOW_DEP: Record<Flow, 'run' | 'runCustom' | 'runMask' | 'runMaskCustom' | 'runNormal'> = { albedo: 'run', custom: 'runCustom', masks: 'runMask', masksCustom: 'runMaskCustom', normal: 'runNormal' };

type Handed = Record<string, unknown>;
const handedTo = (h: Harness, flow: Flow): { inputs: Handed; deps: Handed } => {
  const [inputs, deps] = vi.mocked(h.options.deps![FLOW_DEP[flow]]).mock.calls[0]! as unknown as [Handed, Handed];
  return { inputs, deps };
};

describe('useGenerateHost: what each flow is handed (generate R19, R29)', () => {
  it.each(RUNS)('generate R19 R29 the $flow flow gets the app\'s ports and nothing of another run', async (run) => {
    const h = harness();
    h.choose(run);
    vi.mocked(h.options.store.loadAppSettings).mockResolvedValue({ ...DEFAULT_APP_SETTINGS, enhancerImageMaxPx: 2048 });
    await h.starts('onGenerate');
    const { inputs, deps } = handedTo(h, run.flow);
    const ports = h.options.deps!;
    const names = Object.keys(deps).filter((name) => !/^on[A-Z]/.test(name) && name !== 'signal' && name !== 'report');
    expect(names.sort()).toEqual([...HANDED[run.flow]].sort());
    expect(inputs.projectId).toBe('a');
    const sources: Handed = {
      store: h.options.store, keys: h.options.backends.keys, createImageGenerator: h.options.backends.createImageGenerator, createPromptEnhancer: h.options.backends.createPromptEnhancer,
      renderer: h.options.viewport!.renderer, model: h.options.engineModel, matching: ports.maskMatching, decodeImage: ports.decodeImage, waitForPaint: ports.waitForPaint,
      newId: ports.newId, now: ports.now, scaleImage: ports.scaleImage, fingerprintImage: ports.fingerprintImage,
    };
    for (const name of names) if (name in sources) expect(deps[name], name).toBe(sources[name]);
    if (run.flow === 'albedo' || run.flow === 'masks') expect(deps.engine).toBe(ports.engine);
    if (run.flow === 'custom') expect(deps.engine).toBe(ports.customEngine);
    if (run.flow === 'masksCustom') expect(deps.engine).toEqual({ captureLabelledSheet: undefined });
    if (run.flow === 'normal') expect(deps.engine).toEqual({ validateReturned: undefined });
    else expect(inputs.enhancerImageMaxPx).toBe(2048);
    if (run.channel !== 'albedo') expect(inputs.materials).toHaveLength(2);
    if ('snapshotLook' in deps) {
      (deps.snapshotLook as () => void)();
      expect(h.options.viewport!.snapshotLook).toHaveBeenCalledTimes(1);
    }
  });

  it.each([runOf('masks'), runOf('masksCustom')])('mask-generation R5 the $flow flow gets the masks package question, or one that asks nothing', async (run) => {
    const ensureMasksPackage = vi.fn(async () => undefined);
    const asked = harness();
    asked.choose(run);
    asked.rerender({ ensureMasksPackage });
    await asked.starts('onGenerate');
    expect(handedTo(asked, run.flow).deps.ensureMasksPackage).toBe(ensureMasksPackage);

    const silent = harness();
    silent.choose(run);
    await silent.starts('onGenerate');
    await expect((handedTo(silent, run.flow).deps.ensureMasksPackage as () => Promise<void>)()).resolves.toBeUndefined();
  });

  it('normal-map R10 a normal run with no pictures-changed callback still ends', async () => {
    const h = harness();
    const normal = runOf('normal');
    h.choose(normal);
    h.rerender({ onPicturesChanged: undefined } as unknown as Partial<GenerateHostOptions>);
    await h.finish(await h.starts('onGenerate'), successOf(normal, session()));
    expect(h.panel.getState().status).toBe('idle');
  });

  it('normal-map R7 deps without normal pixel work get the app\'s own', async () => {
    const h = harness();
    h.choose(runOf('normal'));
    h.rerender({ deps: { ...h.options.deps!, normalPixels: undefined } } as unknown as Partial<GenerateHostOptions>);
    await h.starts('onGenerate');
    const pixels = handedTo(h, 'normal').deps.pixels as Record<string, unknown>;
    expect(pixels.work).toBeDefined();
    expect(pixels.decodePicture).toBeTypeOf('function');
    expect(pixels.encodePicture).toBeTypeOf('function');
  });
});

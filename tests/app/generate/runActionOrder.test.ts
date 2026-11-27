// What runActionLifecycle.test.ts does not pin about the five run actions: the order of their calls at the end of a run, how many previews they
// make, and which of them say why a Retry was refused.
import { describe, expect, it, vi } from 'vitest';
import { runCustomAction } from '../../../src/app/generate/runCustomAction';
import { runMaskAction } from '../../../src/app/generate/runMaskAction';
import { runMaskCustomAction } from '../../../src/app/generate/runMaskCustomAction';
import { runNormalAction } from '../../../src/app/generate/runNormalAction';
import { runGenerateAction } from '../../../src/app/generateAction';
import { createGenerateStore, KNOWN_MODELS, type CustomPlanRecord, type RunError, type SheetSettings } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { MATERIALS } from './maskRunFakes';

const serverError: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };
const abortedError: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const NANO: SheetSettings = { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: null };
const CUSTOM_PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: SUNBURST }], aux: null };
const MASK_PLAN: CustomPlanRecord = { sheets: [{ cameras: [0, 1], settings: NANO }], aux: null };

type Panel = ReturnType<typeof createGenerateStore>;
/* eslint-disable @typescript-eslint/no-explicit-any -- one table over five flows with different callback and outcome types */

const picture = (text: string) => ({ blob: new Blob([text]), mimeType: 'image/png' });
const component = { name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' };

interface Kind {
  name: string;
  spec: string;
  action: (projectId: string, deps: any) => Promise<any>;
  prepare: (panel: Panel) => void;
  emit: (deps: any) => void; // everything a flow can report for the run's row
  previews: { live: number; dropped: number }; // makePreview calls for `emit`: in a live run, and when Cancel or leaving came before it
  saysWhyRetryRefused: boolean;
}

const KINDS: Kind[] = [
  {
    name: 'albedo', spec: 'generate R25', action: runGenerateAction,
    prepare: () => undefined,
    emit: (deps) => {
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onImageReturned(picture('image'));
    },
    previews: { live: 2, dropped: 2 },
    saysWhyRetryRefused: false,
  },
  {
    name: 'albedo custom', spec: 'custom R18', action: runCustomAction,
    prepare: (panel) => {
      panel.getState().setMode('custom');
      panel.getState().confirmCustomPlan(CUSTOM_PLAN);
    },
    emit: (deps) => {
      deps.onSheetCaptured(0, new Blob(['snapshot']));
      deps.onSheetReturned(0, picture('image'));
    },
    previews: { live: 2, dropped: 0 },
    saysWhyRetryRefused: true,
  },
  {
    name: 'masks', spec: 'mask-generation R13', action: runMaskAction,
    prepare: (panel) => panel.getState().setChannel('metal-rough'),
    emit: (deps) => {
      deps.onSheetCaptured(new Blob(['sheet']));
      deps.onComponents([component]);
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onImageReturned(picture('image'));
    },
    previews: { live: 3, dropped: 3 },
    saysWhyRetryRefused: false,
  },
  {
    name: 'masks custom', spec: 'mask-generation R22', action: runMaskCustomAction,
    prepare: (panel) => {
      panel.getState().setChannel('metal-rough');
      panel.getState().setMode('custom');
      panel.getState().confirmCustomPlan(MASK_PLAN);
    },
    emit: (deps) => {
      deps.onLabelledSheet(new Blob(['sheet']));
      deps.onComponents([component]);
      deps.onSheetCaptured(0, new Blob(['snapshot']));
      deps.onSheetReturned(0, picture('image'));
    },
    previews: { live: 3, dropped: 0 },
    saysWhyRetryRefused: false,
  },
  {
    name: 'normal', spec: 'normal-map R11', action: runNormalAction,
    prepare: (panel) => {
      panel.getState().selectModel('openai', 'gpt-image-2.5-sunburst');
      panel.getState().setChannel('normal');
    },
    emit: (deps) => {
      deps.onSourceRead(new Blob(['sheet']));
      deps.onImageReturned(picture('height'));
      deps.onNormalMade(new Blob(['normal']));
    },
    previews: { live: 3, dropped: 0 },
    saysWhyRetryRefused: false,
  },
];

// Every call on the panel, the log, the host, the session and onPicturesChanged, in the order made.
function setup(kind: Kind, flow: (kindDeps: any) => unknown, patch: Record<string, unknown> = {}) {
  const calls: string[] = [];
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
  const recorded = <Args extends unknown[], Result>(name: string, call: (...args: Args) => Result) => (...args: Args): Result => {
    calls.push(name);
    return call(...args);
  };
  const wrapped = Object.fromEntries((['beginRun', 'setStep', 'clearRun', 'setNotice', 'failRun'] as const).map((name) => [name, recorded(`panel.${name}`, panel.getState()[name] as (...args: unknown[]) => void)]));
  panel.setState(wrapped);
  const logState = createRunLogStore().getState();
  const log = {
    ...logState,
    begin: recorded('log.begin', logState.begin),
    finish: (...args: Parameters<typeof logState.finish>) => {
      calls.push(`log.finish ${args[1]}`);
      logState.finish(...args);
    },
  };
  const session = { dispose: vi.fn(() => void calls.push('session.dispose')) };
  const enterGenerated = vi.fn(() => {
    calls.push('host.enterGenerated');
    return true;
  });
  const makePreview = vi.fn(async (blob: Blob) => blob);
  const deps: any = {
    panel,
    run: async (_inputs: unknown, flowDeps: any) => {
      calls.push('run');
      return flow(flowDeps);
    },
    runDeps: kind.name === 'albedo custom' ? { models: { listCanvases: () => [], sizeOf: () => 1024 }, now: () => new Date(1000) } : { now: () => new Date(1000) },
    materials: MATERIALS,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    log,
    makePreview,
    loadImageSizes: async () => ({ enhancerImageMaxPx: 1024, referenceImageMaxPx: null }),
    onPicturesChanged: () => void calls.push('host.onPicturesChanged'),
    now: () => 1000,
    ...patch,
  };
  const start = (more: object = {}) => kind.action('p1', { ...deps, ...more });
  // `applied` is normal's way to have a notice after a success; the other kinds have one when the host refuses the set.
  const success = (applied = true) =>
    kind.name === 'normal' ? { ok: true, value: { pictureId: 'n1', applied } } : { ok: true, value: { set: { id: 'set-1' }, session, enhancedPrompt: 'e', droppedAuxIds: [] } };
  const failure = (error: RunError) => ({ ok: false, error, step: 'generate', checkpoint: { sheets: [{}], components: [] }, failedSheets: [] });
  return { panel, calls, enterGenerated, makePreview, start, success, failure };
}

const OPENING = ['log.begin', 'panel.beginRun', 'run', 'panel.setStep'];

type Ending = 'success' | 'failure' | 'aborted' | 'throw';

// Runs one ending; `left` makes the visit end while the run is going, after its first progress report.
async function runEnding(kind: Kind, ending: Ending, left: boolean, noticeAfterSuccess = false): Promise<string[]> {
  let current = true;
  const h = setup(kind, (deps) => {
    deps.report('capture', 0.1);
    if (left) current = false;
    if (ending === 'throw') throw new Error('x');
    if (ending === 'success') return h.success(!noticeAfterSuccess);
    return h.failure(ending === 'aborted' ? abortedError : serverError);
  }, { isCurrentRun: () => current });
  if (noticeAfterSuccess) {
    h.enterGenerated.mockImplementation(() => {
      h.calls.push('host.enterGenerated');
      return false;
    });
  }
  await h.start();
  return h.calls;
}

describe.each(KINDS)('order of the end of a run: $name', (kind) => {
  const normal = kind.name === 'normal';

  it(`generate R19 ${kind.spec} on success the row ends, then the panel is cleared and the result is handed on, with no notice`, async () => {
    const handedOn = normal ? ['host.onPicturesChanged', 'panel.clearRun'] : ['panel.clearRun', 'host.enterGenerated'];
    expect(await runEnding(kind, 'success', false)).toEqual([...OPENING, 'log.finish done', ...handedOn]);
  });

  it(`generate R19 ${kind.spec} a success with something to say sets the notice last`, async () => {
    const handedOn = normal ? ['host.onPicturesChanged', 'panel.clearRun'] : ['panel.clearRun', 'host.enterGenerated'];
    expect(await runEnding(kind, 'success', false, true)).toEqual([...OPENING, 'log.finish done', ...handedOn, 'panel.setNotice']);
  });

  it(`generate R19 ${kind.spec} a success after the project was left ends the row and does only the success work`, async () => {
    const work = normal ? ['host.onPicturesChanged'] : ['session.dispose'];
    expect(await runEnding(kind, 'success', true)).toEqual([...OPENING, 'log.finish done', ...work]);
  });

  it(`generate R25 ${kind.spec} a failure ends the row before the panel fails, and a left project's panel is not touched`, async () => {
    expect(await runEnding(kind, 'failure', false)).toEqual([...OPENING, 'log.finish failed', 'panel.failRun']);
    expect(await runEnding(kind, 'failure', true)).toEqual([...OPENING, 'log.finish failed']);
  });

  it(`generate R10 R25 ${kind.spec} a cancelled result ends the row before the panel is cleared, and a left project's panel is not touched`, async () => {
    expect(await runEnding(kind, 'aborted', false)).toEqual([...OPENING, 'log.finish cancelled', 'panel.clearRun']);
    expect(await runEnding(kind, 'aborted', true)).toEqual([...OPENING, 'log.finish cancelled']);
  });

  it(`generate R25 ${kind.spec} an unexpected throw ends the row before the panel fails, without re-reading pictures`, async () => {
    expect(await runEnding(kind, 'throw', false)).toEqual([...OPENING, 'log.finish failed', 'panel.failRun']);
    expect(await runEnding(kind, 'throw', true)).toEqual([...OPENING, 'log.finish failed']);
  });

  it(`generate R25 ${kind.spec} makes ${kind.previews.live} previews in a live run, ${kind.previews.dropped} after Cancel and ${kind.previews.dropped} after leaving`, async () => {
    const live = setup(kind, (deps) => {
      kind.emit(deps);
      return live.success();
    });
    await live.start();
    expect(live.makePreview).toHaveBeenCalledTimes(kind.previews.live);

    const abort = new AbortController();
    const cancelled = setup(kind, (deps) => {
      abort.abort();
      kind.emit(deps);
      return cancelled.failure(abortedError);
    }, { signal: abort.signal });
    await cancelled.start();
    expect(cancelled.makePreview).toHaveBeenCalledTimes(kind.previews.dropped);

    let current = true;
    const left = setup(kind, (deps) => {
      current = false;
      kind.emit(deps);
      return left.failure(serverError);
    }, { isCurrentRun: () => current });
    await left.start();
    expect(left.makePreview).toHaveBeenCalledTimes(kind.previews.dropped);
  });

  it(`generate R19 ${kind.spec} a refused Retry ${kind.saysWhyRetryRefused ? 'says why in a notice' : 'sets no notice'}`, async () => {
    const h = setup(kind, () => h.success());
    h.panel.getState().setHasKey('gemini', false);
    h.panel.getState().setHasKey('openai', false);
    await h.start({ resume: { checkpoint: { sheets: [] }, logId: 'row-1', failedSheets: [] } });
    expect(h.calls).toEqual(kind.saysWhyRetryRefused ? ['panel.setNotice'] : []);
  });
});

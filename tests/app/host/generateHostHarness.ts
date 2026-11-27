// The host of the Generate panel with the five flows faked, shared by the host test files. The importing file sets the jsdom environment and cleans up.
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createGenerateStore, KNOWN_MODELS, type CustomPlanRecord, type RunError, type SheetSettings } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

const NANO: SheetSettings = { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: null };
export const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0, 1, 2], settings: NANO }, { cameras: [3, 4, 5], settings: NANO }], aux: null };
const picture: PictureRecord = { id: 'a', channel: 'albedo', blobKey: 'pictures/a.png', width: 8, height: 8, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } };
const slot = (materialIndex: number): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel: 'albedo', pictureId: 'a' });
const SET = { id: 'set-1' } as never;
const serverError: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };

export type Flow = 'albedo' | 'custom' | 'masks' | 'masksCustom' | 'normal';
type Channel = 'albedo' | 'metal-rough' | 'normal';

export interface Call {
  flow: Flow;
  inputs: { resume?: unknown; keepWithout?: boolean };
  signal: AbortSignal;
  finish: (outcome: unknown) => void;
}

// One entry per run: the panel setting that selects it, a failure of it and a success of it.
export const RUNS: { flow: Flow; spec: string; channel: Channel; mode: 'standard' | 'custom'; checkpoint: () => object | null; offersKeepWithout: boolean; needsViewport: boolean }[] = [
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
export type Run = (typeof RUNS)[number];
export const runOf = (flow: Flow): Run => RUNS.find((run) => run.flow === flow)!;

export const failureOf = (run: Run, checkpoint: object | null) => ({ ok: false, error: serverError, step: 'generate', ...(checkpoint === null ? {} : { checkpoint }), ...(run.offersKeepWithout ? { failedSheets: [1] } : {}) });
export const successOf = (run: Run, session: unknown) => (run.flow === 'normal' ? { ok: true, value: { pictureId: 'n', applied: true } } : { ok: true, value: { set: SET, session, enhancedPrompt: 'e', droppedAuxIds: [] } });

export function harness() {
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

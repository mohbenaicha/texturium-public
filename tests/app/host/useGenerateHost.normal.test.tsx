// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import type { NormalOutcome, NormalRunDeps, NormalRunInputs } from '../../../src/app/generate/runNormalGenerate';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const picture = (id: string, width = 8, height = 8): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width, height, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string, name = `M${materialIndex}`): SlotRecord => ({ materialIndex, materialName: name, channel: 'albedo', pictureId });
const MATERIALS = [{ index: 0, name: 'M0' }, { index: 1, name: 'M1' }];

function harness(patch: Partial<GenerateHostOptions> = {}, albedo: { pictures: PictureRecord[]; slots: SlotRecord[] } = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] }) {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  const logStore = createRunLogStore();
  const runs: { inputs: NormalRunInputs; deps: NormalRunDeps; finish: (outcome: NormalOutcome) => void }[] = [];
  const runNormal = vi.fn((inputs: NormalRunInputs, deps: NormalRunDeps) => new Promise<NormalOutcome>((resolve) => void runs.push({ inputs, deps, finish: resolve })));
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const backends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true };
  const store = { name: 'store', loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS) };
  const onPicturesChanged = vi.fn();
  const validateReturned = vi.fn();
  const readUvMesh = vi.fn(() => MESH);
  const pixelWork = { prepare: vi.fn(), finish: vi.fn() };
  const options = {
    store,
    projectId: 'a',
    panel,
    backends,
    viewport: null, // a normal run needs no viewport
    engineModel: { name: 'model' },
    project: { ...sampleProjectRecord(), mesh: { ...sampleProjectRecord().mesh, uvSource: 'file' }, ...albedo },
    materials: MATERIALS,
    host,
    canWrite: true,
    reloadModel: vi.fn(async () => null),
    onPicturesChanged,
    runLog: logStore.getState(),
    deps: { runNormal, engine: { validateReturned }, normalPixels: { readUvMesh, work: pixelWork, decodePicture: vi.fn(), encodePicture: vi.fn() }, makePreview: vi.fn(async (blob: Blob) => blob), newId: () => 'id', now: () => new Date(0) },
    ...patch,
  } as unknown as GenerateHostOptions;
  return { panel, logStore, runNormal, runs, store, backends, onPicturesChanged, validateReturned, readUvMesh, pixelWork, options };
}
const MESH = { positions: new Float32Array(9), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) };
const render = (h: ReturnType<typeof harness>) => renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
const done: NormalOutcome = { ok: true, value: { pictureId: 'n', applied: true } };

describe('useGenerateHost: channel inputs (normal-map R2)', () => {
  it('normal-map R2 tells the panel the albedo picture of every material and whether it is square', () => {
    const h = harness();
    render(h);
    expect(h.panel.getState()).toMatchObject({ albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  });

  it('normal-map R2 a source picture that is not square, an original on one material, or no material list is told as such', () => {
    const wide = harness({}, { pictures: [picture('a', 16, 8)], slots: [slot(0, 'a'), slot(1, 'a')] });
    render(wide);
    expect(wide.panel.getState()).toMatchObject({ albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: false });
    const partial = harness({}, { pictures: [picture('a')], slots: [slot(0, 'a')] });
    render(partial);
    expect(partial.panel.getState()).toMatchObject({ albedoInForce: { kind: 'mixed' }, sourceIsSquare: null });
    const unknown = harness({ materials: null });
    render(unknown);
    expect(unknown.panel.getState().albedoInForce).toBeNull();
  });

  it('normal-map R3 the albedo being removed while Normal is chosen switches the panel to Albedo', () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    expect(h.panel.getState().channel).toBe('normal');
    hook.rerender({ ...h.options, project: { ...h.options.project!, slots: [] } });
    expect(h.panel.getState().channel).toBe('albedo');
  });
});

describe('useGenerateHost: the Normal run (normal-map R7, R11)', () => {
  it('normal-map R7 Generate with Normal chosen starts the normal run, not the albedo run, with every material and the app\'s store and keys', async () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runNormal).toHaveBeenCalledTimes(1));
    expect(h.runs[0]!.inputs).toMatchObject({ projectId: 'a', modelId: 'gemini-nano-banana-2.1', materials: [{ materialIndex: 0, materialName: 'M0' }, { materialIndex: 1, materialName: 'M1' }] });
    expect(h.runs[0]!.deps.store).toBe(h.options.store);
    expect(h.runs[0]!.deps.keys).toBe(h.backends.keys);
    expect(h.runs[0]!.deps.engine.validateReturned).toBe(h.validateReturned);
    act(() => h.runs[0]!.finish(done));
    await waitFor(() => expect(h.panel.getState().status).toBe('idle'));
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(1);
  });

  it('normal-map R7 the run reads the shown model\'s mesh through the engine accessor and works off the main thread', async () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runNormal).toHaveBeenCalledTimes(1));
    const { pixels } = h.runs[0]!.deps;
    expect(pixels.readMesh()).toBe(MESH);
    expect(h.readUvMesh).toHaveBeenCalledWith(h.options.engineModel);
    expect(pixels.work).toBe(h.pixelWork);
  });

  it('normal-map R11 Cancel aborts the call and returns the panel to idle with no error', async () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => hook.result.current.onCancel());
    expect(h.runs[0]!.deps.signal.aborted).toBe(true);
    act(() => h.runs[0]!.finish({ ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' } }));
    await waitFor(() => expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null }));
  });

  it('normal-map R11 Retry repeats the call on the same log row', async () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => h.runs[0]!.finish({ ok: false, error: { category: 'server', retryable: true, message: 'The provider failed.' } }));
    await waitFor(() => expect(h.panel.getState().status).toBe('failed'));
    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    act(() => h.runs[1]!.finish(done));
    await waitFor(() => expect(h.panel.getState().status).toBe('idle'));
    expect(h.logStore.getState().records).toHaveLength(1);
    expect(h.logStore.getState().records[0]!.outcome).toBe('done');
  });

  it('normal-map R11 leaving the project aborts the run, and its late result writes nothing to the panel', async () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setChannel('normal'));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    hook.unmount();
    expect(h.runs[0]!.deps.signal.aborted).toBe(true);
    const before = h.panel.getState().status;
    h.runs[0]!.finish({ ok: true, value: { pictureId: 'n', applied: false } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.panel.getState().status).toBe(before);
    expect(h.panel.getState().notice).toBeNull();
  });
});

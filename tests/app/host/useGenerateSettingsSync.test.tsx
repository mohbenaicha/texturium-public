// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateSettingsSync, type GenerateSettingsSyncOptions } from '../../../src/app/host/useGenerateSettingsSync';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import type { GenerateState, ReferenceImage } from '../../../src/generation';
import { referenceBlobKey } from '../../../src/projects/records/blobKeys';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { GenerateSettingsRecord } from '../../../src/projects/records/projectRecords';
import { storeFailure, type StoreResult } from '../../../src/projects/storeError';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ok = { ok: true as const, value: undefined };
const SAVED: GenerateSettingsRecord = {
  prompt: 'stone wall',
  referenceImages: [{ id: 'r1', blobKey: referenceBlobKey('r1'), name: 'r1.png', width: 8, height: 8 }],
  channel: 'albedo',
  normalDetail: 2,
  provider: 'gemini',
  modelId: 'gemini-3.1-flash-image',
  resolutionKey: '4K',
  atlasKey: '1K',
  atlasRender: 'grey',
  tileBorder: true,
  quality: 'high',
  mode: 'standard',
  customPlan: null,
  customSetups: [],
};
const APP_SETUPS = [{ name: 'Shared', plan: { sheets: [], aux: null } }];
const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 4, height: 4, blob: new Blob([id]) });

function harness(patch: { generate?: GenerateSettingsRecord; canWrite?: boolean; loadFails?: boolean; ready?: boolean; catalog?: boolean } = {}) {
  const record = { ...sampleProjectRecord(), setIds: ['set-1'], generate: patch.generate ?? SAVED };
  const store = {
    loadProject: vi.fn(async () => (patch.loadFails ? storeFailure('corrupt', 'broken') : { ok: true as const, value: record })),
    saveProject: vi.fn<(record: unknown) => Promise<StoreResult<void>>>(async () => ok),
    readBlob: vi.fn(async (_projectId: string, key: string) => (key === referenceBlobKey('r1') ? new Blob(['r1']) : null)),
    writeBlob: vi.fn<(...args: unknown[]) => Promise<StoreResult<void>>>(async () => ok),
    deleteBlob: vi.fn<(...args: unknown[]) => Promise<StoreResult<void>>>(async () => ok),
    loadAppSettings: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS, customSetups: APP_SETUPS })),
    saveAppSettings: vi.fn<(patch: unknown) => Promise<StoreResult<void>>>(async () => ok),
  };
  const panel = createGenerateStore();
  panel.getState().setMaxTextureSize(8192);
  if (patch.catalog !== false) panel.getState().setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  const onFull = vi.fn();
  const options: GenerateSettingsSyncOptions = { store, projectId: 'p1', panel, ready: patch.ready ?? true, canWrite: patch.canWrite ?? true, onFull, delayMs: 60_000 };
  return { store, panel, onFull, options, record };
}

async function seeded(h: ReturnType<typeof harness>) {
  const hook = renderHook((props: GenerateSettingsSyncOptions) => useGenerateSettingsSync(props), { initialProps: h.options });
  await waitFor(() => expect(hook.result.current.seeded).toBe(true));
  return hook;
}

describe('useGenerateSettingsSync (generate R22)', () => {
  it('R22 waits for the model list, then fills the panel from the project: prompt, reference files, model, sizes and quality', async () => {
    const h = harness({ ready: false });
    const hook = renderHook((props: GenerateSettingsSyncOptions) => useGenerateSettingsSync(props), { initialProps: h.options });
    await act(async () => undefined);
    expect(hook.result.current.seeded).toBe(false);
    expect(h.panel.getState().prompt).toBe('');
    hook.rerender({ ...h.options, ready: true });
    await waitFor(() => expect(hook.result.current.seeded).toBe(true));
    expect(h.panel.getState()).toMatchObject({ prompt: 'stone wall', provider: 'gemini', modelId: 'gemini-3.1-flash-image', resolutionKey: '4K', atlasKey: '1K' });
    expect(h.panel.getState().references.map((reference) => reference.id)).toEqual(['r1']);
  });

  it('R22 a saved model that the list lacks stays chosen', async () => {
    const h = harness({ catalog: false });
    await seeded(h);
    expect(h.panel.getState().modelId).toBe('gemini-3.1-flash-image');
  });

  it('R22 opening a project clears the earlier project\'s run state, error and notice', async () => {
    const h = harness();
    h.panel.getState().failRun({ category: 'server', retryable: true, message: 'x' });
    h.panel.getState().setNotice('old notice');
    await seeded(h);
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null });
  });

  it('R22 filling the panel saves nothing', async () => {
    const h = harness();
    const hook = await seeded(h);
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).not.toHaveBeenCalled();
    expect(h.store.writeBlob).not.toHaveBeenCalled();
  });

  it('R22 changes are saved together once: the latest fields, with the model fields and set ids as stored', async () => {
    const h = harness();
    const hook = await seeded(h);
    act(() => {
      h.panel.getState().setPrompt('a');
      h.panel.getState().setPrompt('mossy brick');
      h.panel.getState().setAtlasKey('2K');
    });
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).toHaveBeenCalledTimes(1);
    const saved = h.store.saveProject.mock.calls[0]?.[0] as { generate: GenerateSettingsRecord; setIds: string[]; modelBlobKey: string };
    expect(saved.generate).toMatchObject({ prompt: 'mossy brick', atlasKey: '2K', modelId: 'gemini-3.1-flash-image' });
    expect(saved.setIds).toEqual(['set-1']);
    expect(saved.modelBlobKey).toBe(h.record.modelBlobKey);
  });

  it('custom-cameras R5 the panel lists the app-wide setups, and R7 a change of them is stored in the app settings, not the project', async () => {
    const h = harness();
    const hook = await seeded(h);
    expect(h.panel.getState().customSetups).toEqual(APP_SETUPS);
    expect(h.store.saveAppSettings).not.toHaveBeenCalled();
    act(() => h.panel.getState().deleteCustomSetup('Shared'));
    await act(async () => hook.result.current.flush());
    const change = h.store.saveAppSettings.mock.calls[0]?.[0] as (current: typeof DEFAULT_APP_SETTINGS) => unknown;
    expect(change({ ...DEFAULT_APP_SETTINGS, customSetups: APP_SETUPS })).toEqual({ customSetups: [] });
    expect(h.store.saveProject).not.toHaveBeenCalled();
  });

  it('custom-cameras R7 after the project is left, a change of the setups writes nothing', async () => {
    const h = harness();
    const hook = await seeded(h);
    hook.unmount();
    act(() => h.panel.getState().deleteCustomSetup('Shared'));
    expect(h.store.saveAppSettings).not.toHaveBeenCalled();
  });

  it('custom R28 switching the mode and confirming a plan are saved with the project', async () => {
    const h = harness();
    const hook = await seeded(h);
    const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' };
    const plan = { sheets: [{ cameras: [0, 1], settings }], aux: null };
    act(() => {
      h.panel.getState().setMode('custom');
      h.panel.getState().confirmCustomPlan(plan);
    });
    await act(async () => hook.result.current.flush());
    const saved = h.store.saveProject.mock.calls[0]?.[0] as { generate: GenerateSettingsRecord };
    expect(saved.generate).toMatchObject({ mode: 'custom', customPlan: plan });
  });

  it('normal-map R1 and R5 the project\'s channel and Detail fill the panel, and a change of either is saved', async () => {
    const h = harness({ generate: { ...SAVED, channel: 'normal', normalDetail: 4 } });
    h.panel.getState().setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
    const hook = await seeded(h);
    expect(h.panel.getState()).toMatchObject({ channel: 'normal', normalDetail: 4 });
    act(() => {
      h.panel.getState().setNormalDetail(1);
      h.panel.getState().setChannel('albedo');
    });
    await act(async () => hook.result.current.flush());
    const saved = h.store.saveProject.mock.calls[0]?.[0] as { generate: GenerateSettingsRecord };
    expect(saved.generate).toMatchObject({ channel: 'albedo', normalDetail: 1 });
  });

  it('R22 nothing is saved before the delay has passed, and exactly one save when it has', async () => {
    const h = harness();
    await seeded(h);
    vi.useFakeTimers();
    try {
      act(() => h.panel.getState().setPrompt('typing'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(59_999);
      });
      expect(h.store.saveProject).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(h.store.saveProject).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R22 a reference whose file could not be read stays in the record when other fields are saved, and the panel says so', async () => {
    const h = harness({ generate: { ...SAVED, referenceImages: [...SAVED.referenceImages, { id: 'lost', blobKey: referenceBlobKey('lost'), name: 'lost.png', width: 2, height: 2 }] } });
    const hook = await seeded(h);
    expect(h.panel.getState().references.map((reference) => reference.id)).toEqual(['r1']);
    expect(h.panel.getState().notice).toMatch(/could not be read/);
    act(() => h.panel.getState().setPrompt('edited'));
    await act(async () => hook.result.current.flush());
    const saved = h.store.saveProject.mock.calls[0]?.[0] as { generate: GenerateSettingsRecord };
    expect(saved.generate.referenceImages.map((reference) => reference.id)).toEqual(['r1', 'lost']);
  });

  it('R22 a slow save from a visit that was left cannot land after the save of the next visit to the same project', async () => {
    const h = harness();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = await seeded(h);
    h.store.writeBlob.mockImplementationOnce(async () => {
      await gate;
      return ok;
    });
    act(() => {
      h.panel.getState().addReferences([image('r9')]);
      h.panel.getState().setPrompt('old visit');
    });
    first.unmount(); // the flush starts and waits on the file write
    const second = await seeded(h);
    act(() => h.panel.getState().setPrompt('new visit'));
    const savedPrompts: string[] = [];
    h.store.saveProject.mockImplementation(async (record) => {
      savedPrompts.push((record as { generate: GenerateSettingsRecord }).generate.prompt);
      return ok;
    });
    await act(async () => {
      void second.result.current.flush();
      release();
      await gate;
    });
    await waitFor(() => expect(savedPrompts.length).toBeGreaterThanOrEqual(2));
    expect(savedPrompts[savedPrompts.length - 1]).toBe('new visit');
  });

  it('R22 a reference added to the panel is written as a file once, a restored one is not written again', async () => {
    const h = harness();
    const hook = await seeded(h);
    act(() => {
      h.panel.getState().addReferences([image('r2')]);
    });
    await act(async () => hook.result.current.flush());
    act(() => h.panel.getState().setPrompt('again'));
    await act(async () => hook.result.current.flush());
    expect(h.store.writeBlob).toHaveBeenCalledTimes(1);
    expect(h.store.writeBlob.mock.calls[0]?.slice(0, 2)).toEqual(['p1', referenceBlobKey('r2')]);
    const saved = h.store.saveProject.mock.calls[1]?.[0] as { generate: GenerateSettingsRecord };
    expect(saved.generate.referenceImages.map((reference) => reference.id)).toEqual(['r1', 'r2']);
  });

  it('R22 a failed save because the disk is full is reported and the panel keeps its fields', async () => {
    const h = harness();
    h.store.saveProject.mockResolvedValueOnce(storeFailure('quota-exceeded', 'full'));
    const hook = await seeded(h);
    act(() => h.panel.getState().setPrompt('keep me'));
    await act(async () => hook.result.current.flush());
    expect(h.onFull).toHaveBeenCalledTimes(1);
    expect(h.panel.getState().prompt).toBe('keep me');
  });

  it('R22 the changes are written the moment the page turns hidden', async () => {
    const h = harness();
    await seeded(h);
    act(() => h.panel.getState().setPrompt('before hiding'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(h.store.saveProject).toHaveBeenCalledTimes(1));
  });

  it('R22 leaving the project writes what is waiting', async () => {
    const h = harness();
    const hook = await seeded(h);
    act(() => h.panel.getState().setPrompt('before leaving'));
    hook.unmount();
    await waitFor(() => expect(h.store.saveProject).toHaveBeenCalledTimes(1));
  });

  it('R22 a tab that cannot write (the project is open in another tab) saves nothing', async () => {
    const h = harness({ canWrite: false });
    const hook = await seeded(h);
    act(() => h.panel.getState().setPrompt('read only edit'));
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).not.toHaveBeenCalled();
    expect(h.panel.getState().prompt).toBe('read only edit');
  });

  it('R22 a project whose record cannot be read is not seeded: the panel stays away, the failure is given and nothing is saved', async () => {
    const h = harness({ loadFails: true });
    h.panel.getState().setPrompt('left over from the last project');
    const hook = renderHook((props: GenerateSettingsSyncOptions) => useGenerateSettingsSync(props), { initialProps: h.options });
    await waitFor(() => expect(hook.result.current.failure).toBe('broken'));
    expect(hook.result.current.seeded).toBe(false);
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).not.toHaveBeenCalled();
  });

  it.each<[string, (state: GenerateState) => void, keyof GenerateState]>([
    ['beginRun', (state) => state.beginRun(), 'status'],
    ['setStep', (state) => state.setStep('generate', 0.5), 'step'],
    ['setNotice', (state) => state.setNotice('a notice'), 'notice'],
    ['setHasKey', (state) => state.setHasKey('openai', true), 'hasKey'],
  ])('generate R22 %s changes run or feed state only and writes nothing', async (_action, run, changed) => {
    const h = harness();
    const hook = await seeded(h);
    const before = h.panel.getState()[changed];
    act(() => run(h.panel.getState()));
    expect(h.panel.getState()[changed]).not.toBe(before);
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).not.toHaveBeenCalled();
    expect(h.store.writeBlob).not.toHaveBeenCalled();
  });
});

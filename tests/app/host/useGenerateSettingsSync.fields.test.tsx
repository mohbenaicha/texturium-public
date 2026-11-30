// @vitest-environment jsdom
// Every saved panel field on its own causes a save (generate R22; custom R28; normal-map R5): no field is saved only because another one changed.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateSettingsSync, type GenerateSettingsSyncOptions } from '../../../src/app/host/useGenerateSettingsSync';
import { createGenerateStore, type CustomPlanRecord, type GenerateState, type SavedPanelSettings } from '../../../src/generation';
import { referenceBlobKey } from '../../../src/projects/records/blobKeys';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { GenerateSettingsRecord, ProjectRecord } from '../../../src/projects/records/projectRecords';
import type { StoreResult } from '../../../src/projects/storeError';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const STORED: GenerateSettingsRecord = {
  prompt: 'stone wall', referenceImages: [], channel: 'albedo', normalDetail: 2, provider: 'gemini', modelId: 'gemini-3.1-flash-image', resolutionKey: '4K',
  atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: 'high', mode: 'standard', customPlan: null, customSetups: [],
};
const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: null } }], aux: null };

type Change = { [Field in keyof SavedPanelSettings]: { change: Pick<GenerateState, Field>; record: Partial<GenerateSettingsRecord> } };

// Typed by SavedPanelSettings: a saved field added there without a line here does not type-check.
const CHANGES: Change = {
  prompt: { change: { prompt: 'wet moss' }, record: { prompt: 'wet moss' } },
  references: {
    change: { references: [{ id: 'r9', name: 'r9.png', width: 4, height: 6, blob: new Blob(['r9']) }] },
    record: { referenceImages: [{ id: 'r9', blobKey: referenceBlobKey('r9'), name: 'r9.png', width: 4, height: 6 }] },
  },
  channel: { change: { channel: 'metal-rough' }, record: { channel: 'metal-rough' } },
  normalDetail: { change: { normalDetail: 4 }, record: { normalDetail: 4 } },
  provider: { change: { provider: 'openai' }, record: { provider: 'openai' } },
  modelId: { change: { modelId: 'another-model' }, record: { modelId: 'another-model' } },
  resolutionKey: { change: { resolutionKey: '2K' }, record: { resolutionKey: '2K' } },
  atlasKey: { change: { atlasKey: '4K' }, record: { atlasKey: '4K' } },
  atlasRender: { change: { atlasRender: 'viewport' }, record: { atlasRender: 'viewport' } },
  tileBorder: { change: { tileBorder: false }, record: { tileBorder: false } },
  quality: { change: { quality: 'low' }, record: { quality: 'low' } },
  mode: { change: { mode: 'custom' }, record: { mode: 'custom' } },
  customPlan: { change: { customPlan: PLAN }, record: { customPlan: PLAN } },
};

describe('useGenerateSettingsSync: each saved field (generate R22; custom R28; normal-map R5)', () => {
  it.each(Object.entries(CHANGES))('generate R22 custom R28 normal-map R5 changing only %s saves the project once, with the new value', async (_field, { change, record }) => {
    const project: ProjectRecord = { ...sampleProjectRecord(), generate: STORED };
    const ok = { ok: true as const, value: undefined };
    const store = {
      loadProject: vi.fn(async () => ({ ok: true as const, value: project })),
      saveProject: vi.fn<(saved: ProjectRecord) => Promise<StoreResult<void>>>(async () => ok),
      readBlob: vi.fn(async () => null),
      writeBlob: vi.fn(async () => ok),
      deleteBlob: vi.fn(async () => ok),
      loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS),
      saveAppSettings: vi.fn(async () => ok),
    };
    const panel = createGenerateStore();
    panel.getState().setMaxTextureSize(8192);
    const options: GenerateSettingsSyncOptions = { store, projectId: 'p1', panel, ready: true, canWrite: true, onFull: vi.fn(), delayMs: 60_000 };
    const hook = renderHook(() => useGenerateSettingsSync(options));
    await waitFor(() => expect(hook.result.current.seeded).toBe(true));
    const before = panel.getState();

    act(() => panel.setState(change as Partial<GenerateState>));
    expect(Object.keys(change).every((key) => panel.getState()[key as keyof GenerateState] !== before[key as keyof GenerateState])).toBe(true);
    await act(async () => hook.result.current.flush());

    expect(store.saveProject).toHaveBeenCalledTimes(1);
    expect(store.saveProject.mock.calls[0]![0].generate).toMatchObject(record);
  });
});

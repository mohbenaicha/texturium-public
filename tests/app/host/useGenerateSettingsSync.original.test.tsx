// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateSettingsSync, type GenerateSettingsSyncOptions } from '../../../src/app/host/useGenerateSettingsSync';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import type { ReferenceImage } from '../../../src/generation';
import { referenceBlobKey, referenceOriginalBlobKey } from '../../../src/projects/records/blobKeys';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { GenerateSettingsRecord } from '../../../src/projects/records/projectRecords';
import { storeFailure, type StoreResult } from '../../../src/projects/storeError';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ok = { ok: true as const, value: undefined };
const PICTURE = referenceBlobKey('r1');
const ORIGINAL = referenceOriginalBlobKey('r1');
const baseRecord = (references: GenerateSettingsRecord['referenceImages']): GenerateSettingsRecord => ({
  prompt: '', referenceImages: references, channel: 'albedo', normalDetail: 2, provider: 'gemini', modelId: 'gemini-3.1-flash-image', resolutionKey: '4K', atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: 'high', mode: 'standard', customPlan: null, customSetups: [],
});
const PRISTINE = baseRecord([{ id: 'r1', blobKey: PICTURE, name: 'r1.png', width: 8, height: 8 }]);
const EDITED = baseRecord([{ id: 'r1', blobKey: PICTURE, name: 'r1.png', width: 4, height: 4, originalBlobKey: ORIGINAL, originalWidth: 8, originalHeight: 8 }]);

function harness(generate: GenerateSettingsRecord) {
  const calls: string[] = [];
  const record = { ...sampleProjectRecord(), setIds: ['set-1'], generate };
  const blobs = new Map<string, Blob>([[PICTURE, new Blob(['picture'], { type: 'image/png' })], [ORIGINAL, new Blob(['original'], { type: 'image/jpeg' })]]);
  const store = {
    loadProject: vi.fn(async () => ({ ok: true as const, value: record })),
    saveProject: vi.fn<(record: unknown) => Promise<StoreResult<void>>>(async () => { calls.push('saveProject'); return ok; }),
    readBlob: vi.fn(async (_projectId: string, key: string) => blobs.get(key) ?? null),
    writeBlob: vi.fn<(...args: unknown[]) => Promise<StoreResult<void>>>(async (_p, key) => { calls.push(`write ${String(key)}`); return ok; }),
    deleteBlob: vi.fn<(...args: unknown[]) => Promise<StoreResult<void>>>(async (_p, key) => { calls.push(`delete ${String(key)}`); return ok; }),
    loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS),
    saveAppSettings: vi.fn(async () => ok),
  };
  const panel = createGenerateStore();
  panel.getState().setMaxTextureSize(8192);
  panel.getState().setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  const options: GenerateSettingsSyncOptions = { store, projectId: 'p1', panel, ready: true, canWrite: true, onFull: vi.fn(), delayMs: 60_000 };
  return { store, panel, options, calls, blobs };
}
async function seeded(h: ReturnType<typeof harness>) {
  const hook = renderHook((props: GenerateSettingsSyncOptions) => useGenerateSettingsSync(props), { initialProps: h.options });
  await waitFor(() => expect(hook.result.current.seeded).toBe(true));
  return hook;
}
const edit = (blob: Blob) => ({ blob, width: 4, height: 4 });
const savedRecord = (h: ReturnType<typeof harness>, call = -1) => (h.store.saveProject.mock.calls.at(call)?.[0] as { generate: GenerateSettingsRecord }).generate.referenceImages[0]!;

describe('useGenerateSettingsSync reference originals (reference-editor R17, D15)', () => {
  it('R17 an edited reference opens with its original, and a record without originals opens pristine', async () => {
    const edited = harness(EDITED);
    await seeded(edited);
    const reference = edited.panel.getState().references[0] as ReferenceImage;
    expect(reference.original).toMatchObject({ width: 8, height: 8, mime: 'image/jpeg' });
    expect(reference.original!.blob).toBe(edited.blobs.get(ORIGINAL));
    const pristine = harness(PRISTINE);
    await seeded(pristine);
    expect(pristine.panel.getState().references[0]!.original).toBeUndefined();
  });

  it('R17 an edit is saved original first, then the picture, then the record, which names the original', async () => {
    const h = harness(PRISTINE);
    const hook = await seeded(h);
    act(() => h.panel.getState().replaceReference('r1', edit(new Blob(['edited'], { type: 'image/png' }))));
    await act(async () => hook.result.current.flush());
    expect(h.calls).toEqual([`write ${ORIGINAL}`, `write ${PICTURE}`, 'saveProject']);
    expect(savedRecord(h)).toMatchObject({ originalBlobKey: ORIGINAL, originalWidth: 8, originalHeight: 8, width: 4, height: 4 });
  });

  it('R17 a second edit rewrites the picture but never the unchanged original', async () => {
    const h = harness(PRISTINE);
    const hook = await seeded(h);
    act(() => h.panel.getState().replaceReference('r1', edit(new Blob(['one']))));
    await act(async () => hook.result.current.flush());
    h.calls.length = 0;
    act(() => h.panel.getState().replaceReference('r1', edit(new Blob(['two']))));
    await act(async () => hook.result.current.flush());
    expect(h.calls).toEqual([`write ${PICTURE}`, 'saveProject']);
  });

  it('R17 Restore writes the original bytes back as the picture and deletes the original file after the record is saved', async () => {
    const h = harness(EDITED);
    const hook = await seeded(h);
    const originalBlob = h.blobs.get(ORIGINAL)!;
    act(() => h.panel.getState().restoreReference('r1'));
    await act(async () => hook.result.current.flush());
    expect(h.store.writeBlob).toHaveBeenCalledWith('p1', PICTURE, originalBlob);
    expect(h.calls).toEqual([`write ${PICTURE}`, 'saveProject', `delete ${ORIGINAL}`]);
    expect(savedRecord(h).originalBlobKey).toBeUndefined();
  });

  it('R17 removing an edited reference deletes its original file after the record is saved', async () => {
    const h = harness(EDITED);
    const hook = await seeded(h);
    act(() => h.panel.getState().removeReference('r1'));
    await act(async () => hook.result.current.flush());
    expect(h.calls).toEqual(['saveProject', `delete ${ORIGINAL}`]);
  });

  it('R17 if the picture cannot be written the record is not saved, so the stored picture still has its original', async () => {
    const h = harness(PRISTINE);
    const hook = await seeded(h);
    h.store.writeBlob.mockImplementation(async (_p, key) => (key === PICTURE ? storeFailure('quota-exceeded', 'full') : ok));
    act(() => h.panel.getState().replaceReference('r1', edit(new Blob(['edited']))));
    await act(async () => hook.result.current.flush());
    expect(h.store.saveProject).not.toHaveBeenCalled();
    expect(h.store.deleteBlob).not.toHaveBeenCalled();
  });

  it('R17 an unedited save writes nothing and deletes nothing', async () => {
    const h = harness(EDITED);
    const hook = await seeded(h);
    act(() => h.panel.getState().setPrompt('x'));
    await act(async () => hook.result.current.flush());
    expect(h.store.writeBlob).not.toHaveBeenCalled();
    expect(h.store.deleteBlob).not.toHaveBeenCalled();
  });
});

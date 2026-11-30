// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppBackends } from '../../../src/shell/backends/appBackends';
import { AppBackendsProvider } from '../../../src/shell/backends/AppBackendsProvider';
import { useGenerateWiring } from '../../../src/app/host/useGenerateWiring';
import { generateStore } from '../../../src/generation';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import { storeFailure } from '../../../src/projects/storeError';
import type { Viewport } from '../../../src/viewport';
import { createMemoryVaultStorage } from '../../keys/memoryVaultStorage';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const ok = { ok: true as const, value: undefined };
const ENHANCER = { provider: 'gemini' as const, modelId: 'gemini-3.5-flash-lite' };

function harness(patch: { prompt?: string; loadFails?: boolean; canWrite?: boolean; renderLimit?: number } = {}) {
  const record = sampleProjectRecord();
  const project = { ...record, generate: { ...record.generate, prompt: patch.prompt ?? 'a mossy stone', referenceImages: [] } };
  const store = {
    loadProject: vi.fn(async () => (patch.loadFails ? storeFailure('corrupt', 'The project record is damaged.') : { ok: true as const, value: project })),
    saveProject: vi.fn(async () => ok),
    readBlob: vi.fn(async () => null),
    writeBlob: vi.fn(async () => ok),
    loadAppSettings: vi.fn(async () => ({ enhancer: ENHANCER, customSetups: [] })),
    saveAppSettings: vi.fn(async () => ok),
  };
  const backends: AppBackends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), vaultStorage: createMemoryVaultStorage(), kdfIterations: 1000, discoverModels: vi.fn(async () => ({ ok: true as const, value: [] })) };
  const reportFull = vi.fn();
  const options = {
    store: store as unknown as ProjectStore,
    reportFull,
    projectId: record.id,
    viewport: patch.renderLimit === undefined ? null : ({ renderer: { capabilities: { maxTextureSize: patch.renderLimit } } } as unknown as Viewport),
    engineModel: null,
    project: null,
    host: { enterGenerated: vi.fn(() => true), open: null, busy: false },
    canWrite: patch.canWrite ?? true,
    reloadModel: vi.fn(async () => null),
  };
  const wrapper = ({ children }: { children: React.ReactNode }) => <AppBackendsProvider backends={backends}>{children}</AppBackendsProvider>;
  const hook = renderHook(() => useGenerateWiring(options), { wrapper });
  return { store, reportFull, hook };
}

describe('useGenerateWiring', () => {
  it('generate R22 settings R7 the panel is not ready until the project\'s settings and the saved enhancer are on it, and then they are', async () => {
    const { hook, store } = harness({ prompt: 'wired prompt' });
    expect(hook.result.current.ready).toBe(false);
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(generateStore.getState().prompt).toBe('wired prompt');
    expect(generateStore.getState().enhancer).toEqual(ENHANCER);
    expect(hook.result.current.settingsFailure).toBeNull();
    expect(store.loadProject).toHaveBeenCalledWith(sampleProjectRecord().id);
  });

  it('generate R22 a project whose settings cannot be read keeps the panel away and says why', async () => {
    const { hook } = harness({ loadFails: true });
    await waitFor(() => expect(hook.result.current.settingsFailure).toBe('The project record is damaged.'));
    expect(hook.result.current.ready).toBe(false);
  });

  it('generate R20 the renderer\'s texture limit reaches the panel', async () => {
    harness({ renderLimit: 4096 });
    await waitFor(() => expect(generateStore.getState().maxTextureSize).toBe(4096));
  });

  it('generate R18 a project open read-only tells the panel it is read-only', async () => {
    const { hook } = harness({ canWrite: false });
    await waitFor(() => expect(generateStore.getState().readOnly).toBe(true));
    expect(hook.result.current.panel.onGenerate).toBeTypeOf('function');
  });
});

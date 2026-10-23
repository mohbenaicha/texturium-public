// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useModelSettings } from '../../../src/app/settings/useModelSettings';
import type { ProviderModelRecord } from '../../../src/generation';
import type { Provider } from '../../../src/keys';
import type { CatalogCacheRecord } from '../../../src/projects/records/appSettingsRecord';
import { createTestStore } from '../../projects/store/storeFixtures';

afterEach(cleanup);

const model = (provider: Provider, id: string, displayName = id): ProviderModelRecord => ({ provider, id, role: 'vision-text', displayName, verified: true, resolutions: [], qualityLevels: [] });
const cached = (fetchedAt: string, gemini: ProviderModelRecord[]): CatalogCacheRecord => ({ fetchedAt, gemini: gemini as unknown as Record<string, unknown>[], openai: [] });

function fakeVault(keyed: Provider[]) {
  const have = new Set(keyed);
  const listeners = new Set<() => void>();
  return {
    hasKey: (provider: Provider) => have.has(provider),
    on: (_event: 'status-changed', listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    remove(provider: Provider) {
      have.delete(provider);
      listeners.forEach((listener) => listener());
    },
    listenerCount: () => listeners.size,
  };
}

async function setup(options: { keyed?: Provider[]; keysLoaded?: boolean; refreshed?: CatalogCacheRecord | null } = {}) {
  const test = await createTestStore();
  const vault = fakeVault(options.keyed ?? ['gemini']);
  const hook = renderHook((props: { keysLoaded: boolean; refreshed: CatalogCacheRecord | null }) => useModelSettings(test.store, vault, props.keysLoaded, props.refreshed), {
    initialProps: { keysLoaded: options.keysLoaded ?? true, refreshed: options.refreshed ?? null },
  });
  return { ...test, vault, hook };
}

const labels = (options: { label: string }[]): string[] => options.map((option) => option.label);

describe('useModelSettings', () => {
  it('settings R5 nothing is reported loaded until the stored vault and the saved settings are both read', async () => {
    const { hook } = await setup({ keysLoaded: false });
    await act(async () => undefined);
    expect(hook.result.current.loaded).toBe(false);
    expect(hook.result.current.keyed).toEqual([]);
    hook.rerender({ keysLoaded: true, refreshed: null });
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    expect(hook.result.current.keyed).toEqual(['gemini']);
  });

  it('settings R5 offers Automatic and the keyed provider\'s models with Automatic selected, and no models for a provider without a key', async () => {
    const { hook } = await setup({ keyed: ['gemini'] });
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    expect(labels(hook.result.current.options)).toEqual(['Automatic', 'Gemini · Gemini 3.8 Flash', 'Gemini · Gemini 3.5 Flash Lite']);
    expect(hook.result.current.value).toBe('');
    expect(hook.result.current.updatedAt).toBeNull();
  });

  it('settings R5 choosing a model stores it and selects it, and Automatic stores none', async () => {
    const { store, hook } = await setup();
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    await act(() => hook.result.current.choose('gemini:gemini-3.5-flash-lite'));
    expect(hook.result.current.value).toBe('gemini:gemini-3.5-flash-lite');
    expect((await store.loadAppSettings()).enhancer).toEqual({ provider: 'gemini', modelId: 'gemini-3.5-flash-lite' });
    await act(() => hook.result.current.choose(''));
    expect(hook.result.current.value).toBe('');
    expect((await store.loadAppSettings()).enhancer).toBeNull();
  });

  it('settings R5 a refused save shows its message and goes back to the last stored choice', async () => {
    const { store, hook } = await setup();
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    vi.spyOn(store, 'saveAppSettings').mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    await act(() => hook.result.current.choose('gemini:gemini-3.5-flash-lite'));
    expect(hook.result.current.saveError).toBe('Browser storage is full.');
    expect(hook.result.current.value).toBe('');
  });

  it('settings R5 the next choice clears an earlier save error', async () => {
    const { store, hook } = await setup();
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    vi.spyOn(store, 'saveAppSettings').mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    await act(() => hook.result.current.choose('gemini:gemini-3.5-flash-lite'));
    await act(() => hook.result.current.choose('gemini:gemini-3.8-flash'));
    expect(hook.result.current.saveError).toBeNull();
  });

  it('settings R5 a key removed while the section is open leaves the list at once, and the listener is released on leaving', async () => {
    const { vault, hook } = await setup({ keyed: ['gemini'] });
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    act(() => vault.remove('gemini'));
    expect(hook.result.current.keyed).toEqual([]);
    expect(labels(hook.result.current.options)).toEqual(['Automatic']);
    hook.unmount();
    expect(vault.listenerCount()).toBe(0);
  });

  it('settings R6 the cached list from the last Refresh replaces the shipped table and its time is reported', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ catalog: cached('2026-10-20T09:30:00.000Z', [model('gemini', 'g-cached', 'Cached Gemini')]) });
    const vault = fakeVault(['gemini']);
    const hook = renderHook(() => useModelSettings(test.store, vault, true, null));
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    expect(labels(hook.result.current.options)).toEqual(['Automatic', 'Gemini · Cached Gemini']);
    expect(hook.result.current.updatedAt).toBe('2026-10-20T09:30:00.000Z');
  });

  it('settings R6 a Refresh that finishes after the section opened shows its lists, and one that finished before wins over the cache', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ catalog: cached('2026-10-19T00:00:00.000Z', [model('gemini', 'g-old', 'Old Gemini')]) });
    const vault = fakeVault(['gemini']);
    const fresh = cached('2026-10-22T08:00:00.000Z', [model('gemini', 'g-new', 'New Gemini')]);
    const hook = renderHook((props: { refreshed: CatalogCacheRecord | null }) => useModelSettings(test.store, vault, true, props.refreshed), { initialProps: { refreshed: null as CatalogCacheRecord | null } });
    await waitFor(() => expect(hook.result.current.loaded).toBe(true));
    hook.rerender({ refreshed: fresh });
    expect(labels(hook.result.current.options)).toEqual(['Automatic', 'Gemini · New Gemini']);
    expect(hook.result.current.updatedAt).toBe(fresh.fetchedAt);
    hook.unmount();
    const early = renderHook(() => useModelSettings(test.store, vault, true, fresh));
    await waitFor(() => expect(early.result.current.loaded).toBe(true));
    expect(early.result.current.updatedAt).toBe(fresh.fetchedAt);
  });
});

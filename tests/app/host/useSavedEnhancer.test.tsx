// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSavedEnhancer } from '../../../src/app/host/useSavedEnhancer';
import { createGenerateStore } from '../../../src/generation';
import { createTestStore } from '../../projects/store/storeFixtures';

describe('useSavedEnhancer', () => {
  it('settings R7 applies the saved choice to the panel once ready, and only then reports applied', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ enhancer: { provider: 'openai', modelId: 'gpt-6-luna' } });
    const panel = createGenerateStore();
    const { result, rerender } = renderHook(({ ready }) => useSavedEnhancer(store, panel, ready), { initialProps: { ready: false } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current.applied).toBe(false);
    expect(panel.getState().enhancer).toBeNull();
    rerender({ ready: true });
    await waitFor(() => expect(result.current.applied).toBe(true));
    expect(panel.getState().enhancer).toEqual({ provider: 'openai', modelId: 'gpt-6-luna' });
  });

  it('settings R7 no saved choice (the default applies) puts none on the panel, replacing an earlier choice', async () => {
    const { store } = await createTestStore();
    const panel = createGenerateStore();
    panel.getState().setEnhancer({ provider: 'gemini', modelId: 'left-over' });
    const { result } = renderHook(() => useSavedEnhancer(store, panel, true));
    await waitFor(() => expect(result.current.applied).toBe(true));
    expect(panel.getState().enhancer).toBeNull();
  });

  it('settings R7 a saved choice whose provider has no key is still applied', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ enhancer: { provider: 'gemini', modelId: 'gemini-3.8-flash' } });
    const panel = createGenerateStore();
    panel.getState().setHasKey('gemini', false);
    const { result } = renderHook(() => useSavedEnhancer(store, panel, true));
    await waitFor(() => expect(result.current.applied).toBe(true));
    expect(panel.getState().enhancer).toEqual({ provider: 'gemini', modelId: 'gemini-3.8-flash' });
  });

  it('settings R7 settings that cannot be read leave the default and do not block the panel', async () => {
    const failing = { loadAppSettings: async () => Promise.reject(new Error('unreadable')) };
    const panel = createGenerateStore();
    const { result } = renderHook(() => useSavedEnhancer(failing, panel, true));
    await waitFor(() => expect(result.current.applied).toBe(true));
    expect(panel.getState().enhancer).toBeNull();
  });
});

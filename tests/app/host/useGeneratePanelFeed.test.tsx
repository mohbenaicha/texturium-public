// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGeneratePanelFeed, type PanelFeedVault } from '../../../src/app/host/useGeneratePanelFeed';
import { createGenerateStore, KNOWN_MODELS, pickEnhancerModel } from '../../../src/generation';
import type { ProviderModelRecord } from '../../../src/generation';
import type { Provider } from '../../../src/keys';
import { resolved } from '../../keys/fakeResolveKey';

afterEach(cleanup);

type VaultState = { status: 'none' | 'locked' | 'unlocked'; stored: Provider[]; keys: Partial<Record<Provider, string>> };

function fakeVault(initial: VaultState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const vault: PanelFeedVault = {
    isReady: () => state.status === 'unlocked',
    hasKey: (provider: Provider) => state.stored.includes(provider),
    resolveKey: async (provider: Provider) => resolved(state.status === 'unlocked' ? (state.keys[provider] ?? null) : null),
    on: (_event, listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    vault,
    change(next: VaultState) {
      state = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

const shipped = (provider: Provider): ProviderModelRecord[] => KNOWN_MODELS.filter((model) => model.provider === provider);
const found: ProviderModelRecord = { provider: 'gemini', id: 'gemini-found-1', role: 'image', displayName: 'Found', verified: false, resolutions: [], qualityLevels: [] };
const LOCKED: VaultState = { status: 'locked', stored: ['gemini'], keys: {} };
const UNLOCKED: VaultState = { status: 'unlocked', stored: ['gemini'], keys: { gemini: 'AIza-secret' } };

function setup(initial: VaultState, options: { keysLoaded?: boolean; maxTextureSize?: number; discover?: ReturnType<typeof vi.fn> } = {}) {
  const panel = createGenerateStore();
  const { vault, change } = fakeVault(initial);
  const discover = options.discover ?? vi.fn(async () => ({ ok: true as const, value: [found] }));
  const hookProps = { keys: vault, keysLoaded: options.keysLoaded ?? true, panel, maxTextureSize: options.maxTextureSize ?? 8192, discover: discover as never };
  const view = renderHook((props) => useGeneratePanelFeed(props), { initialProps: hookProps });
  return { panel, change, discover, view, hookProps };
}

describe('useGeneratePanelFeed', () => {
  it('R20 sets nothing and is not ready until the stored vault has been read', () => {
    const { panel, view, hookProps } = setup(LOCKED, { keysLoaded: false });
    expect(view.result.current.ready).toBe(false);
    expect(panel.getState().hasKey).toEqual({ gemini: false, openai: false, openrouter: false });
    view.rerender({ ...hookProps, keysLoaded: true });
    expect(panel.getState().hasKey).toEqual({ gemini: true, openai: false, openrouter: false });
  });

  it('R20 once loaded, the flags and the shipped list follow the stored keys while the vault is locked, and the enhancer stays unset', async () => {
    const { panel, view, discover } = setup(LOCKED);
    await waitFor(() => expect(view.result.current.ready).toBe(true));
    expect(panel.getState().hasKey).toEqual({ gemini: true, openai: false, openrouter: false });
    expect(panel.getState().catalog).toEqual({ gemini: shipped('gemini'), openai: [], openrouter: [] });
    expect(panel.getState().enhancer).toBeNull();
    expect(pickEnhancerModel({ enhancer: null, provider: 'gemini', catalog: panel.getState().catalog })).not.toBeNull();
    expect(discover).not.toHaveBeenCalled();
  });

  it('R20 a key added, removed or wiped (status-changed) updates the flags and the list', () => {
    const { panel, change } = setup({ status: 'none', stored: [], keys: {} });
    expect(panel.getState().catalog).toEqual({ gemini: [], openai: [], openrouter: [] });
    change({ status: 'locked', stored: ['gemini', 'openai'], keys: {} });
    expect(panel.getState().hasKey).toEqual({ gemini: true, openai: true, openrouter: false });
    expect(panel.getState().catalog.openai).toEqual(shipped('openai'));
    change({ status: 'locked', stored: ['openai'], keys: {} });
    expect(panel.getState().hasKey).toEqual({ gemini: false, openai: true, openrouter: false });
    expect(panel.getState().catalog.gemini).toEqual([]);
    change({ status: 'locked', stored: ['openrouter'], keys: {} });
    expect(panel.getState().hasKey).toEqual({ gemini: false, openai: false, openrouter: true });
    expect(panel.getState().catalog.openrouter.length).toBeGreaterThan(0);
    change({ status: 'none', stored: [], keys: {} });
    expect(panel.getState().hasKey).toEqual({ gemini: false, openai: false, openrouter: false });
    expect(panel.getState().catalog).toEqual({ gemini: [], openai: [], openrouter: [] });
  });

  it('R20 models are asked for only after the vault is unlocked, with the key read at that moment, and replace the provider\'s list', async () => {
    const { panel, change, discover } = setup(LOCKED);
    expect(discover).not.toHaveBeenCalled();
    change(UNLOCKED);
    await waitFor(() => expect(panel.getState().catalog.gemini).toEqual([found]));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(discover).toHaveBeenCalledWith('gemini', 'AIza-secret', expect.any(AbortSignal));
    expect(panel.getState().catalog.openai).toEqual([]);
  });

  it('R20 a failed request keeps the shipped list', async () => {
    const discover = vi.fn(async () => ({ ok: false as const, error: { category: 'network-or-blocked', retryable: true, message: 'x' } }));
    const { panel, change } = setup(LOCKED, { discover });
    change(UNLOCKED);
    await waitFor(() => expect(discover).toHaveBeenCalled());
    await act(async () => undefined);
    expect(panel.getState().catalog.gemini).toEqual(shipped('gemini'));
  });

  it('R20 an answer that arrives after the vault status changed is dropped', async () => {
    let finish: (value: { ok: true; value: ProviderModelRecord[] }) => void = () => undefined;
    let seenSignal: AbortSignal | undefined;
    const discover = vi.fn((_provider: Provider, _key: string, signal: AbortSignal) => {
      seenSignal = signal;
      return new Promise<{ ok: true; value: ProviderModelRecord[] }>((resolve) => {
        finish = resolve;
      });
    });
    const { panel, change } = setup(LOCKED, { discover });
    change(UNLOCKED);
    await waitFor(() => expect(discover).toHaveBeenCalled());
    change({ status: 'locked', stored: ['gemini'], keys: {} });
    expect(seenSignal?.aborted).toBe(true);
    await act(async () => finish({ ok: true, value: [found] }));
    expect(panel.getState().catalog.gemini).toEqual(shipped('gemini'));
  });

  it('R20 a discovered list stays while the vault locks, and is dropped with its key', async () => {
    const { panel, change } = setup(LOCKED);
    change(UNLOCKED);
    await waitFor(() => expect(panel.getState().catalog.gemini).toEqual([found]));
    change(LOCKED);
    expect(panel.getState().catalog.gemini).toEqual([found]);
    change({ status: 'none', stored: [], keys: {} });
    expect(panel.getState().catalog.gemini).toEqual([]);
  });

  it('R16 the device\'s maximum texture size comes from the renderer; an unknown size changes nothing', () => {
    const known = setup(LOCKED, { maxTextureSize: 4096 });
    expect(known.panel.getState().maxTextureSize).toBe(4096);
    const unknown = setup(LOCKED, { maxTextureSize: 0 });
    expect(unknown.panel.getState().maxTextureSize).toBe(0);
  });
});

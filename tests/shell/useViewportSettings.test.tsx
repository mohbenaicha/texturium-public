// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useViewportSettings, type SettingsViewport } from '../../src/shell/useViewportSettings';
import { DEFAULT_VIEWPORT_SETTINGS, type ViewportSettings } from '../../src/viewport';
import { createTestStore } from '../projects/store/storeFixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function fakeViewport() {
  let onSettingsChanged: ((settings: ViewportSettings) => void) | null = null;
  const viewport: SettingsViewport = {
    setSettings: vi.fn(),
    on: ((event: string, listener: (settings: ViewportSettings) => void) => {
      if (event === 'settings-changed') onSettingsChanged = listener;
      return () => {
        onSettingsChanged = null;
      };
    }) as SettingsViewport['on'],
  };
  return { viewport, emitSettingsChanged: (settings: ViewportSettings) => onSettingsChanged?.(settings) };
}

function stubStore(saved: Record<string, unknown> = {}) {
  const saveAppSettings = vi.fn(async () => ({ ok: true as const, value: undefined }));
  const loadAppSettings = vi.fn(async () => ({ viewport: saved }) as never);
  return { store: { loadAppSettings, saveAppSettings }, saveAppSettings };
}

describe('useViewportSettings', () => {
  it('R14 shows the defaults, then the saved settings, and applies them to the viewport', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, hdri: 'overcast' } });
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useViewportSettings(store, viewport));
    expect(result.current.settings).toEqual(DEFAULT_VIEWPORT_SETTINGS);
    await waitFor(() => expect(result.current.settings.hdri).toBe('overcast'));
    expect(viewport.setSettings).toHaveBeenCalledWith(expect.objectContaining({ hdri: 'overcast' }));
  });

  it('R14 a change reaches the viewport at once and is saved once after the quiet time', async () => {
    const { store, saveAppSettings } = stubStore();
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useViewportSettings(store, viewport, { saveDelayMs: 50 }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    vi.useFakeTimers();
    act(() => result.current.change({ wireframe: true }));
    act(() => result.current.change({ environmentIntensity: 2 }));
    expect(viewport.setSettings).toHaveBeenCalledWith({ wireframe: true });
    expect(result.current.settings).toMatchObject({ wireframe: true, environmentIntensity: 2 });
    expect(saveAppSettings).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(saveAppSettings).toHaveBeenCalledTimes(1);
    expect(saveAppSettings).toHaveBeenCalledWith({ viewport: expect.objectContaining({ wireframe: true, environmentIntensity: 2 }) });
  });

  it('R14 a settings-changed event from the viewport updates the state and is saved', async () => {
    const { store, saveAppSettings } = stubStore();
    const { viewport, emitSettingsChanged } = fakeViewport();
    const { result } = renderHook(() => useViewportSettings(store, viewport, { saveDelayMs: 50 }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    vi.useFakeTimers();
    act(() => emitSettingsChanged({ ...DEFAULT_VIEWPORT_SETTINGS, environmentRotationDeg: 120 }));
    expect(result.current.settings.environmentRotationDeg).toBe(120);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(saveAppSettings).toHaveBeenCalledWith({ viewport: expect.objectContaining({ environmentRotationDeg: 120 }) });
  });

  it('R14 a change made before the load finished is ignored and nothing is saved for it', async () => {
    const { store, saveAppSettings } = stubStore();
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useViewportSettings(store, viewport, { saveDelayMs: 0 }));
    act(() => result.current.change({ wireframe: true }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.settings.wireframe).toBe(false);
    expect(saveAppSettings).not.toHaveBeenCalled();
  });

  it('R14 closing the view saves a change that is still waiting', async () => {
    const { store } = await createTestStore();
    const { viewport } = fakeViewport();
    const { result, unmount } = renderHook(() => useViewportSettings(store, viewport, { saveDelayMs: 60_000 }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    act(() => result.current.change({ autoRotate: true }));
    unmount();
    await waitFor(async () => expect((await store.loadAppSettings()).viewport['autoRotate']).toBe(true));
  });

  it('R14 leaving the page saves a change that is still waiting', async () => {
    const { store } = await createTestStore();
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useViewportSettings(store, viewport, { saveDelayMs: 60_000 }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    act(() => result.current.change({ wireframe: true }));
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(async () => expect((await store.loadAppSettings()).viewport['wireframe']).toBe(true));
  });

  it('R14 without a viewport nothing is applied and the saved settings are still shown', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, wireframe: true } });
    const { result } = renderHook(() => useViewportSettings(store, null));
    await waitFor(() => expect(result.current.settings.wireframe).toBe(true));
  });
});

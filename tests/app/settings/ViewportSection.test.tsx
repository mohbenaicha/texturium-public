// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewportSection } from '../../../src/app/settings/ViewportSection';
import { loadViewportSettings } from '../../../src/app/viewportSettingsPersistence';
import { DEFAULT_VIEWPORT_SETTINGS } from '../../../src/viewport';
import { createTestStore } from '../../projects/store/storeFixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wireframe = (): HTMLInputElement => screen.getByRole('switch', { name: 'Wireframe' }) as HTMLInputElement;

describe('ViewportSection', () => {
  it('settings R8 shows the gear popover controls on the saved settings', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, wireframe: true } });
    render(<ViewportSection store={store} saveDelayMs={5} />);
    await waitFor(() => expect(wireframe().checked).toBe(true));
    expect(screen.getByRole('switch', { name: 'Auto rotate' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset to defaults' })).toBeTruthy();
  });

  it('settings R8 a change is written once after the quiet time to the app-wide record', async () => {
    const { store } = await createTestStore();
    const save = vi.spyOn(store, 'saveAppSettings');
    render(<ViewportSection store={store} saveDelayMs={300} />); // long enough that a loaded machine still makes both clicks inside one quiet time
    await waitFor(() => expect(wireframe().disabled).toBe(false));
    fireEvent.click(wireframe());
    fireEvent.click(screen.getByRole('switch', { name: 'Auto rotate' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(await loadViewportSettings(store)).toMatchObject({ wireframe: true, autoRotate: true });
  });

  it('settings R8 Reset to defaults puts every setting back and saves them', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, wireframe: true, autoRotate: true, environmentIntensity: 2 } });
    render(<ViewportSection store={store} saveDelayMs={5} />);
    await waitFor(() => expect(wireframe().checked).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(wireframe().checked).toBe(false));
    await waitFor(async () => expect(await loadViewportSettings(store)).toEqual(DEFAULT_VIEWPORT_SETTINGS));
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectViewportControls } from '../../../src/app/settings/ProjectViewportControls';
import { ViewportSection } from '../../../src/shell/settings/ViewportSection';
import { loadViewportSettings } from '../../../src/shell/viewportSettingsPersistence';
import { DEFAULT_VIEWPORT_SETTINGS } from '../../../src/viewport';
import { createTestStore } from '../../projects/store/storeFixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wireframe = (): HTMLInputElement => screen.getByRole('switch', { name: 'Wireframe' }) as HTMLInputElement;

describe('ViewportSection', () => {
  it('settings R12 it is a titled page with a description and one card per subsection, and Reset to defaults is the action of the last card', async () => {
    const { store } = await createTestStore();
    render(<ViewportSection store={store} renderControls={ProjectViewportControls} saveDelayMs={5} />);
    await waitFor(() => expect(wireframe().disabled).toBe(false));
    const page = screen.getByRole('region', { name: 'Viewport' });
    expect(within(page).getByText(/defaults every project starts with/)).toBeTruthy();
    const groups = within(page).getAllByRole('group').filter((group) => group.classList.contains('settings-card'));
    expect(groups.map((group) => group.querySelector('h3')?.textContent)).toEqual(['Light', 'HDRI', 'Metal', 'Roughness', 'Normal', 'Shading', 'Mesh', 'Defaults']);
    const reset = within(groups[groups.length - 1]!).getByRole('button', { name: 'Reset to defaults' });
    expect(reset.closest('[data-actions]')).not.toBeNull();
    expect(within(groups[0]!).getByRole('switch', { name: 'Auto rotate' })).toBeTruthy();
    expect(within(groups[4]!).getByRole('slider', { name: 'Strength' })).toBeTruthy();
    expect(within(groups[6]!).getByRole('switch', { name: 'Wireframe' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Grid' })).toBeNull(); // viewport-layout R24: only the corner button
    expect(within(page).queryByText(/Puts every viewport setting back/)).toBeNull(); // settings R20: the Defaults card has no hint
  });

  it('settings R8 shows the gear popover controls on the saved settings', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, wireframe: true } });
    render(<ViewportSection store={store} renderControls={ProjectViewportControls} saveDelayMs={5} />);
    await waitFor(() => expect(wireframe().checked).toBe(true));
    expect(screen.getByRole('switch', { name: 'Auto rotate' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset to defaults' })).toBeTruthy();
  });

  it('settings R8 a change is written once after the quiet time to the app-wide record', async () => {
    const { store } = await createTestStore();
    const save = vi.spyOn(store, 'saveAppSettings');
    render(<ViewportSection store={store} renderControls={ProjectViewportControls} saveDelayMs={300} />); // long enough that a loaded machine still makes both clicks inside one quiet time
    await waitFor(() => expect(wireframe().disabled).toBe(false));
    fireEvent.click(wireframe());
    fireEvent.click(screen.getByRole('switch', { name: 'Auto rotate' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(await loadViewportSettings(store)).toMatchObject({ wireframe: true, autoRotate: true });
  });

  it('settings R8 Reset to defaults puts every setting back and saves them', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { ...DEFAULT_VIEWPORT_SETTINGS, wireframe: true, autoRotate: true, environmentIntensity: 2 } });
    render(<ViewportSection store={store} renderControls={ProjectViewportControls} saveDelayMs={5} />);
    await waitFor(() => expect(wireframe().checked).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(wireframe().checked).toBe(false));
    await waitFor(async () => expect(await loadViewportSettings(store)).toEqual(DEFAULT_VIEWPORT_SETTINGS));
  });
});

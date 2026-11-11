// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_SECTIONS, type SettingsSection } from '../../../src/app/router';
import { ProjectSettingsView as SettingsView } from '../../../src/app/settings/ProjectSettingsView';
import type { AppBackends } from '../../../src/shell/backends/appBackends';
import { AppBackendsProvider } from '../../../src/shell/backends/AppBackendsProvider';
import type { ProjectImportState } from '../../../src/projects/ui/ImportProjectButton';
import { createMemoryVaultStorage } from '../../keys/memoryVaultStorage';
import { createTestStore, sampleNewProject } from '../../projects/store/storeFixtures';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

beforeEach(() => {
  window.location.hash = '';
});

const backends = (): AppBackends => ({ createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), vaultStorage: createMemoryVaultStorage(), kdfIterations: 1000 });
const idleImport: ProjectImportState = { importing: false, progress: null, message: null, error: null, start: vi.fn(async () => undefined) };

async function show(section: SettingsSection = 'api-keys') {
  const test = await createTestStore();
  render(
    <AppBackendsProvider backends={backends()}>
      <SettingsView store={test.store} section={section} projectImport={idleImport} />
    </AppBackendsProvider>,
  );
  return test;
}

describe('SettingsView', () => {
  it('settings R2 the navigation lists the five sections in order and marks the current one', async () => {
    await show('shortcuts');
    const links = within(screen.getByRole('navigation', { name: 'Settings sections' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['API keys', 'Models', 'Viewport', 'Shortcuts', 'Storage']);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([null, null, null, 'page', null]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(SETTINGS_SECTIONS.map((section) => `#/settings/${section}`));
    expect(screen.getByTestId('settings-view').getAttribute('data-section')).toBe('shortcuts');
  });

  it('settings R3 the API keys section shows both key rows', async () => {
    await show('api-keys');
    expect(screen.getByRole('group', { name: 'Gemini' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'OpenAI' })).toBeTruthy();
  });

  it('settings R2 Back goes to the remembered open project', async () => {
    const test = await createTestStore();
    const created = await test.store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    await test.store.saveAppSettings({ lastOpenProjectId: created.value.id });
    render(
      <AppBackendsProvider backends={backends()}>
        <SettingsView store={test.store} section="api-keys" projectImport={idleImport} />
      </AppBackendsProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/p/${created.value.id}`));
  });

  it('settings R2 each of the viewport, shortcuts and storage sections shows its own content', async () => {
    await show('viewport');
    expect(screen.getByRole('heading', { name: 'Viewport' })).toBeTruthy();
    cleanup();
    await show('shortcuts');
    expect(screen.getByRole('heading', { name: 'Shortcuts' })).toBeTruthy();
    cleanup();
    await show('storage');
    expect(screen.getByRole('button', { name: 'Keep my data' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import project' })).toBeTruthy();
  });

  it('settings R13 the Delete all data dialog names what the projection app keeps in a project', async () => {
    const test = await show('storage');
    await test.store.createProject(sampleNewProject());
    fireEvent.click(await screen.findByRole('button', { name: 'Delete all data' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/models, textures, projection sets and thumbnails/);
  });

  it('settings R2 Back goes to the project list when nothing is remembered', async () => {
    await show();
    window.location.hash = '#/settings/api-keys';
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(window.location.hash).toBe('#/projects'));
  });
});

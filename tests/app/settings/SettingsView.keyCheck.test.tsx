// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsSection } from '../../../src/app/router';
import { ProjectSettingsView as SettingsView } from '../../../src/app/settings/ProjectSettingsView';
import type { AppBackends } from '../../../src/shell/backends/appBackends';
import { AppBackendsProvider } from '../../../src/shell/backends/AppBackendsProvider';
import type { ProviderError, ProviderModelRecord, Result } from '../../../src/generation';
import type { ProjectImportState } from '../../../src/projects/ui/ImportProjectButton';
import { GEMINI, PASSWORD } from '../../keys/ui/keysHarness';
import { createMemoryVaultStorage } from '../../keys/memoryVaultStorage';
import { createTestStore } from '../../projects/store/storeFixtures';

afterEach(cleanup);
beforeEach(() => {
  window.location.hash = '';
});

const idleImport: ProjectImportState = { importing: false, progress: null, message: null, error: null, start: vi.fn(async () => undefined) };
const REFUSED = 'Gemini refused this key. Check it and replace it.';
type Answer = Result<ProviderModelRecord[], ProviderError>;

async function openSettings(answer: Answer) {
  const { store } = await createTestStore();
  const discoverModels = vi.fn(async () => answer);
  const backends: AppBackends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), vaultStorage: createMemoryVaultStorage(), kdfIterations: 1000, discoverModels };
  const tree = (section: SettingsSection) => (
    <AppBackendsProvider backends={backends}>
      <SettingsView store={store} section={section} projectImport={idleImport} />
    </AppBackendsProvider>
  );
  const view = render(tree('api-keys'));
  return { view, tree, discoverModels, user: userEvent.setup() };
}

const row = () => within(screen.getByRole('group', { name: 'Gemini' }));

async function saveFirstKey(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(row().getByRole('button', { name: 'Add key' }));
  await user.type(row().getByLabelText('Gemini key'), GEMINI);
  await user.click(row().getByRole('button', { name: 'Save' }));
  await user.type(screen.getByLabelText('Password'), PASSWORD);
  await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Create' }));
  await waitFor(() => expect(row().getByText('Encrypted, unlocked')).toBeTruthy());
}

describe('SettingsView key check', () => {
  it('settings R4 a key the provider refuses is flagged on its row and kept', async () => {
    const { user, discoverModels } = await openSettings({ ok: false, error: { category: 'auth', retryable: false, message: 'Rejected.' } });
    await saveFirstKey(user);
    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(discoverModels).toHaveBeenCalledTimes(1);
    expect(row().getByRole('button', { name: 'Replace' })).toBeTruthy(); // the key is still stored
  });

  it('settings R4 a failure that does not say the key is wrong flags nothing', async () => {
    const { user, discoverModels } = await openSettings({ ok: false, error: { category: 'network-or-blocked', retryable: true, message: 'Offline.' } });
    await saveFirstKey(user);
    await waitFor(() => expect(discoverModels).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('settings R4 the flag stays while Settings is open when another section is shown and back', async () => {
    const { user, view, tree } = await openSettings({ ok: false, error: { category: 'auth', retryable: false, message: 'Rejected.' } });
    await saveFirstKey(user);
    await screen.findByText(REFUSED);
    view.rerender(tree('viewport'));
    view.rerender(tree('api-keys'));
    expect(screen.getByText(REFUSED)).toBeTruthy();
  });

  it('settings R4 nothing is checked when the section opens with a key already stored', async () => {
    const { user, view, tree, discoverModels } = await openSettings({ ok: true, value: [] });
    await saveFirstKey(user);
    await waitFor(() => expect(discoverModels).toHaveBeenCalledTimes(1));
    view.unmount();
    discoverModels.mockClear();
    render(tree('api-keys'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(discoverModels).not.toHaveBeenCalled();
  });
});

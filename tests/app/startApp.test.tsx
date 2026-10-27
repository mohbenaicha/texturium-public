// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp } from '../../src/app/startApp';
import { storeFailure } from '../../src/projects/storeError';
import { createMemoryVaultStorage } from '../keys/memoryVaultStorage';
import { createTestStore } from '../projects/store/storeFixtures';

let root: HTMLElement;
let stop: (() => void) | undefined;

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  window.location.hash = '';
});

afterEach(() => {
  act(() => stop?.());
  stop = undefined;
  root.remove();
});

describe('startApp', () => {
  it('R6 a store that cannot open shows its message and nothing else', async () => {
    await act(async () => {
      stop = await startApp(root, { openStore: async () => storeFailure('storage-unavailable', 'Storage is turned off in this browser.') });
    });
    expect(root.textContent).toContain('Storage is turned off in this browser.');
    expect(root.querySelector('[data-testid="app-shell"]')).toBeNull();
  });

  it('R5 with nothing open the app lands on the list', async () => {
    const { store } = await createTestStore();
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    expect(root.querySelector('[data-testid="list-view"]')).not.toBeNull();
  });

  it('R5 a settings address shows the settings view with its section', async () => {
    const { store } = await createTestStore();
    window.location.hash = '#/settings/storage';
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    expect(root.querySelector('[data-testid="settings-view"]')?.getAttribute('data-section')).toBe('storage');
  });

  it('R5 an address for a project that is gone lands on the list with a notice and the list address', async () => {
    const { store } = await createTestStore();
    window.location.hash = '#/p/missing';
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    expect(root.querySelector('[data-testid="list-view"]')).not.toBeNull();
    expect(root.textContent).toContain('That project no longer exists.');
    expect(window.location.hash).toBe('#/projects');
  });

  it('R5 an address changed while the start decision is being read is the one that is shown', async () => {
    const { store } = await createTestStore();
    let changed = false;
    const slowStore = {
      ...store,
      loadAppSettings: async () => {
        if (!changed) {
          changed = true;
          window.location.hash = '#/settings/models';
        }
        return store.loadAppSettings();
      },
    };
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: slowStore }) });
    });
    expect(root.querySelector('[data-testid="settings-view"]')?.getAttribute('data-section')).toBe('models');
  });

  it('R21 the app is drawn inside the backends provider, with the injected vault storage read once', async () => {
    const { store } = await createTestStore();
    const vaultStorage = createMemoryVaultStorage();
    const load = vi.spyOn(vaultStorage, 'load');
    await act(async () => {
      stop = await startApp(root, {
        openStore: async () => ({ ok: true, value: store }),
        backends: { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), vaultStorage, kdfIterations: 1000 },
      });
    });
    expect(root.querySelector('[data-testid="list-view"]')).not.toBeNull();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  });

  it('R5 changing the address afterwards changes the view', async () => {
    const { store } = await createTestStore();
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    await act(async () => {
      window.location.hash = '#/settings/models';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(root.querySelector('[data-testid="settings-view"]')?.getAttribute('data-section')).toBe('models');
  });
});

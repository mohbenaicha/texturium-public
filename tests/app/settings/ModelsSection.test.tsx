// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelsSection } from '../../../src/app/settings/ModelsSection';
import type { ModelInfo, ProviderError, Result } from '../../../src/generation';
import type { KeyResult, Provider } from '../../../src/keys';
import { createTestStore } from '../../projects/store/storeFixtures';

afterEach(cleanup);

const model = (provider: Provider, id: string, displayName = id): ModelInfo => ({ provider, id, role: 'vision-text', displayName, verified: true, resolutions: [], qualityLevels: [] });
const unlocked: KeyResult<void> = { ok: true, value: undefined };

function fakeVault(keyed: Provider[], unlock: () => Promise<KeyResult<void>> = async () => unlocked) {
  const listeners = new Set<() => void>();
  const have = new Set(keyed);
  return {
    hasKey: (provider: Provider) => have.has(provider),
    getKey: (provider: Provider) => (have.has(provider) ? `${provider}-secret-key` : null),
    ensureUnlocked: vi.fn(unlock),
    on: (_event: 'status-changed', listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setKeyed(provider: Provider, present: boolean) {
      if (present) have.add(provider);
      else have.delete(provider);
      listeners.forEach((listener) => listener());
    },
  };
}

type Discover = (provider: Provider, key: string, signal: AbortSignal) => Promise<Result<ModelInfo[], ProviderError>>;
const answers = (lists: Partial<Record<Provider, ModelInfo[]>>): Discover => async (provider) => ({ ok: true, value: lists[provider] ?? [] });
const noDiscover: Discover = async () => ({ ok: true, value: [] });

async function show(options: { keyed?: Provider[]; discover?: Discover; keysLoaded?: boolean; unlock?: () => Promise<KeyResult<void>> } = {}) {
  const test = await createTestStore();
  const vault = fakeVault(options.keyed ?? ['gemini'], options.unlock);
  const discover = vi.fn(options.discover ?? noDiscover);
  const view = render(<ModelsSection store={test.store} vault={vault} keysLoaded={options.keysLoaded ?? true} discover={discover} />);
  return { ...test, vault, discover, view };
}

const dropdown = (): HTMLButtonElement => screen.getByRole('combobox', { name: 'Prompt enhancer model' }) as HTMLButtonElement;
const optionLabels = (): string[] => {
  fireEvent.click(dropdown());
  const labels = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent ?? '');
  fireEvent.click(dropdown());
  return labels;
};

describe('ModelsSection', () => {
  it('settings R5 shows only a loading state until the vault is read, then the dropdown with Automatic selected', async () => {
    const { view, store, vault, discover } = await show({ keysLoaded: false });
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Add a key under API keys first.')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    view.rerender(<ModelsSection store={store} vault={vault} keysLoaded discover={discover} />);
    await waitFor(() => expect(dropdown().textContent).toContain('Automatic'));
  });

  it('settings R5 with no stored key the dropdown is disabled and the section says to add a key first', async () => {
    await show({ keyed: [] });
    await waitFor(() => expect(screen.getByText('Add a key under API keys first.')).toBeTruthy());
    expect(dropdown().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('settings R5 lists Automatic and the vision-text models of keyed providers, from the shipped table when nothing is cached', async () => {
    await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    expect(optionLabels()).toEqual(['Automatic', 'Gemini · Gemini 3.8 Flash', 'Gemini · Gemini 3.5 Flash Lite']);
    expect(screen.getByText('Showing the built-in list')).toBeTruthy();
  });

  it('settings R5 choosing a model saves it at once, and Automatic saves none', async () => {
    const { store } = await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.5 Flash Lite' }));
    await waitFor(async () => expect((await store.loadAppSettings()).enhancer).toEqual({ provider: 'gemini', modelId: 'gemini-3.5-flash-lite' }));
    expect(dropdown().textContent).toContain('Gemini 3.5 Flash Lite');
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Automatic' }));
    await waitFor(async () => expect((await store.loadAppSettings()).enhancer).toBeNull());
  });

  it('settings R5 a stored choice that is not in the list stays selected as "(not in the list)"', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ enhancer: { provider: 'openai', modelId: 'gone-model' } });
    render(<ModelsSection store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().textContent).toBe('gone-model (not in the list)'));
  });

  it('settings R5 a failed save shows the reason and the dropdown shows the stored value again', async () => {
    const test = await createTestStore();
    vi.spyOn(test.store, 'saveAppSettings').mockResolvedValue({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    render(<ModelsSection store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.8 Flash' }));
    expect(await screen.findByText('Browser storage is full.')).toBeTruthy();
    expect(dropdown().textContent).toContain('Automatic');
  });

  it('settings R5 removing a key while the section is open updates the dropdown', async () => {
    const { vault } = await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    vault.setKeyed('gemini', false);
    await waitFor(() => expect(dropdown().disabled).toBe(true));
  });

  it('settings R6 Refresh stores the lists, shows them and the time, and unlocks only then', async () => {
    const { store, vault } = await show({ keyed: ['gemini'], discover: answers({ gemini: [model('gemini', 'g-live', 'Live Gemini')] }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    expect(vault.ensureUnlocked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByText(/^Updated /)).toBeTruthy());
    expect(vault.ensureUnlocked).toHaveBeenCalledOnce();
    expect(optionLabels()).toEqual(['Automatic', 'Gemini · Live Gemini']);
    const saved = (await store.loadAppSettings()).catalog;
    expect(saved?.gemini.map((entry) => entry['id'])).toEqual(['g-live']);
    expect(saved?.openai).toEqual([]);
  });

  it('settings R6 a cancelled password question does nothing and shows no error', async () => {
    const { store, discover } = await show({ unlock: async () => ({ ok: false, error: { code: 'password-cancelled', message: 'No password was entered.' } }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(discover).not.toHaveBeenCalled();
    expect((await store.loadAppSettings()).catalog).toBeNull();
  });

  it('settings R6 a wrong password shows its message and changes nothing', async () => {
    const { store } = await show({ unlock: async () => ({ ok: false, error: { code: 'wrong-password', message: 'That password is not right.' } }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('That password is not right.')).toBeTruthy();
    expect((await store.loadAppSettings()).catalog).toBeNull();
  });

  it('settings R6 a refused key is named, the other provider\'s list is stored', async () => {
    const discover: Discover = async (provider) =>
      provider === 'gemini' ? { ok: false, error: { category: 'auth', retryable: false, message: 'Rejected.' } } : { ok: true, value: [model('openai', 'o-live', 'Live OpenAI')] };
    const { store } = await show({ keyed: ['gemini', 'openai'], discover });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Gemini refused the key.')).toBeTruthy();
    await waitFor(async () => expect((await store.loadAppSettings()).catalog?.openai.map((entry) => entry['id'])).toEqual(['o-live']));
  });

  it('settings R6 when every provider fails nothing is written', async () => {
    const { store } = await show({ discover: async () => ({ ok: false, error: { category: 'server', retryable: true, message: 'The provider had a problem.' } }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Gemini: The provider had a problem.')).toBeTruthy();
    expect((await store.loadAppSettings()).catalog).toBeNull();
  });

  it('settings R6 a failed write shows its reason and keeps the old lists', async () => {
    const { store } = await show({ discover: answers({ gemini: [model('gemini', 'g-live')] }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    vi.spyOn(store, 'saveAppSettings').mockResolvedValue({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Browser storage is full.')).toBeTruthy();
    expect(optionLabels()).toEqual(['Automatic', 'Gemini · Gemini 3.8 Flash', 'Gemini · Gemini 3.5 Flash Lite']);
  });

  it('settings R6 Refresh is busy while it runs and a second press is ignored', async () => {
    let finish: (value: Result<ModelInfo[], ProviderError>) => void = () => undefined;
    const { discover } = await show({ discover: () => new Promise((resolve) => void (finish = resolve)) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).toBe('true'));
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    finish({ ok: true, value: [model('gemini', 'g-live')] });
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).not.toBe('true'));
    expect(discover).toHaveBeenCalledTimes(1);
  });

  it('settings R6 a refresh that ends after the section was left is still stored', async () => {
    let finish: (value: Result<ModelInfo[], ProviderError>) => void = () => undefined;
    const { store, view } = await show({ discover: () => new Promise((resolve) => void (finish = resolve)) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).toBe('true'));
    view.unmount();
    finish({ ok: true, value: [model('gemini', 'g-late')] });
    await waitFor(async () => expect((await store.loadAppSettings()).catalog?.gemini.map((entry) => entry['id'])).toEqual(['g-late']));
  });

  it('settings R6 the cached list is shown instead of the shipped table when the section opens', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ catalog: { fetchedAt: '2026-10-20T09:30:00.000Z', gemini: [model('gemini', 'g-cached', 'Cached Gemini') as unknown as Record<string, unknown>], openai: [] } });
    render(<ModelsSection store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    expect(optionLabels()).toEqual(['Automatic', 'Gemini · Cached Gemini']);
    expect(screen.getByText(/^Updated /)).toBeTruthy();
  });

  it('settings R6 Refresh does not put a key into storage or the console', async () => {
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const { store } = await show({ discover: answers({ gemini: [model('gemini', 'g-live')] }) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByText(/^Updated /)).toBeTruthy());
    expect(JSON.stringify(await store.loadAppSettings())).not.toContain('secret-key');
    for (const spy of [log, warn, error]) expect(JSON.stringify(spy.mock.calls)).not.toContain('secret-key');
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelsSection, type ModelsSectionProps } from '../../../src/shell/settings/ModelsSection';
import { useModelListRefresh } from '../../../src/shell/settings/useModelListRefresh';
import type { ProviderError, ProviderModelRecord, Result } from '../../../src/generation';
import type { KeyResult, Provider } from '../../../src/keys';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import { createTestStore } from '../../projects/store/storeFixtures';
import { resolved } from '../../keys/fakeResolveKey';

type SaveResult = Awaited<ReturnType<ProjectStore['saveAppSettings']>>;

afterEach(cleanup);

const model = (provider: Provider, id: string, displayName = id): ProviderModelRecord => ({ provider, id, role: 'vision-text', displayName, verified: true, resolutions: [], qualityLevels: [] });
const unlocked: KeyResult<void> = { ok: true, value: undefined };

function fakeVault(keyed: Provider[], unlock: () => Promise<KeyResult<void>> = async () => unlocked) {
  const listeners = new Set<() => void>();
  const have = new Set(keyed);
  return {
    hasKey: (provider: Provider) => have.has(provider),
    resolveKey: async (provider: Provider) => resolved(have.has(provider) ? `${provider}-secret-key` : null),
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

type Discover = (provider: Provider, key: string, signal: AbortSignal) => Promise<Result<ProviderModelRecord[], ProviderError>>;
const answers = (lists: Partial<Record<Provider, ProviderModelRecord[]>>): Discover => async (provider) => ({ ok: true, value: lists[provider] ?? [] });
const noDiscover: Discover = async () => ({ ok: true, value: [] });

type HostProps = Omit<ModelsSectionProps, 'refresh' | 'vault'> & { vault: ReturnType<typeof fakeVault>; discover: Discover; hidden?: boolean };

// What SettingsView does: the refresh lives above the section, which can be hidden (another section shown) and shown again.
function Host({ hidden = false, discover, ...section }: HostProps): React.JSX.Element {
  const refresh = useModelListRefresh(section.store, section.vault, discover);
  return hidden ? <p>Another section</p> : <ModelsSection {...section} refresh={refresh} />;
}

async function show(options: { keyed?: Provider[]; discover?: Discover; keysLoaded?: boolean; unlock?: () => Promise<KeyResult<void>> } = {}) {
  const test = await createTestStore();
  const vault = fakeVault(options.keyed ?? ['gemini'], options.unlock);
  const discover = vi.fn(options.discover ?? noDiscover);
  const view = render(<Host store={test.store} vault={vault} keysLoaded={options.keysLoaded ?? true} discover={discover} />);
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
  it('settings R12 it is a titled page of two cards: the enhancer dropdown in a labelled row, and the model list with Refresh as its action', async () => {
    await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    const page = screen.getByRole('region', { name: 'Models' });
    expect(within(page).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Prompt enhancer', 'Max reference image size', 'Model lists']);
    expect(dropdown().closest('[data-control]')).not.toBeNull();
    expect(within(page).getAllByText('Prompt enhancer model').some((text) => text.closest('[data-label]') !== null)).toBe(true);
    expect(screen.getByRole('button', { name: 'Refresh' }).closest('[data-actions]')).not.toBeNull();
  });

  it('settings R20 the Models page has no description line, the reference size says what it does, and the model list row has no hint', async () => {
    await show();
    const page = screen.getByRole('region', { name: 'Models' });
    expect(page.querySelector('.settings-page__description')).toBeNull();
    expect(await within(page).findByText('If you add a reference image, it can be scaled to this resolution to save on token costs.')).toBeTruthy();
    expect(within(page).queryByText(/Asks each service/)).toBeNull();
    expect(within(page).queryByText(/Smaller references save tokens/)).toBeNull();
  });

  it('settings R12 the no-key note shows in the enhancer card, under its row', async () => {
    await show({ keyed: [] });
    const note = await screen.findByText('Add a key under API keys first.');
    expect(note.closest('[data-messages]')?.closest('[role="group"]')?.getAttribute('aria-labelledby')).toBe(screen.getByRole('heading', { name: 'Prompt enhancer' }).id);
  });

  it('settings R5 shows only a loading state until the vault is read, then the dropdown with the default selected', async () => {
    const { view, store, vault, discover } = await show({ keysLoaded: false });
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Add a key under API keys first.')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    view.rerender(<Host store={store} vault={vault} keysLoaded discover={discover} />);
    await waitFor(() => expect(dropdown().textContent).toContain('Gemini 3.8 Flash'));
  });

  it('settings R5 with no stored key the dropdown is disabled and the section says to add a key first', async () => {
    await show({ keyed: [] });
    await waitFor(() => expect(screen.getByText('Add a key under API keys first.')).toBeTruthy());
    expect(dropdown().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('settings R5 lists the vision-text models of keyed providers (no Automatic row), from the shipped table when nothing is cached', async () => {
    await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    expect(optionLabels()).toEqual(['Gemini · Gemini 3.5 Flash Lite', 'Gemini · Gemini 3.8 Flash']); // sorted by name within the provider group (generate R4)
    expect(screen.getByText('Showing the built-in list')).toBeTruthy();
  });

  it('settings R5 choosing a model saves it at once', async () => {
    const { store } = await show({ keyed: ['gemini'] });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.5 Flash Lite' }));
    await waitFor(async () => expect((await store.loadAppSettings()).enhancer).toEqual({ provider: 'gemini', modelId: 'gemini-3.5-flash-lite' }));
    expect(dropdown().textContent).toContain('Gemini 3.5 Flash Lite');
  });

  const enhancerSize = (): HTMLButtonElement => screen.getByRole('combobox', { name: 'Max image size for enhancer' }) as HTMLButtonElement;
  const referenceSize = (): HTMLButtonElement => screen.getByRole('combobox', { name: 'Reference image size' }) as HTMLButtonElement;
  const pick = (control: HTMLButtonElement, option: string): void => {
    fireEvent.click(control);
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  it('settings R14 the enhancer image size sits in the Prompt enhancer card with its hint, defaults to 1024 × 1024 and is enabled without a key', async () => {
    await show({ keyed: [] });
    await waitFor(() => expect(enhancerSize().textContent).toContain('1024 × 1024'));
    expect(enhancerSize().disabled).toBe(false);
    const card = screen.getByRole('heading', { name: 'Prompt enhancer' }).closest('[role="group"]') as HTMLElement;
    expect(card.contains(enhancerSize())).toBe(true);
    expect(within(card).getByText('Max image size sent to the model above (smaller images save on token costs).')).toBeTruthy();
    fireEvent.click(enhancerSize());
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['2048 × 2048', '1024 × 1024', '512 × 512']);
  });

  it('settings R14 the reference image size is its own card, defaults to 1024 × 1024 and offers the three sizes first', async () => {
    await show({ keyed: ['gemini'] });
    await waitFor(() => expect(referenceSize().textContent).toContain('1024 × 1024'));
    const card = screen.getByRole('heading', { name: 'Max reference image size' }).closest('[role="group"]') as HTMLElement;
    expect(card.contains(referenceSize())).toBe(true);
    fireEvent.click(referenceSize());
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['2048 × 2048', '1024 × 1024', '512 × 512', 'Original size']);
  });

  it('settings R14 choosing a size saves it at once, and Original saves null', async () => {
    const { store } = await show({ keyed: ['gemini'] });
    await waitFor(() => expect(enhancerSize().disabled).toBe(false));
    pick(enhancerSize(), '512 × 512');
    await waitFor(async () => expect((await store.loadAppSettings()).enhancerImageMaxPx).toBe(512));
    pick(referenceSize(), '2048 × 2048');
    await waitFor(async () => expect((await store.loadAppSettings()).referenceImageMaxPx).toBe(2048));
    expect(referenceSize().textContent).toContain('2048 × 2048');
    pick(referenceSize(), 'Original size');
    await waitFor(async () => expect((await store.loadAppSettings()).referenceImageMaxPx).toBeNull());
  });

  it('settings R14 saved sizes are shown when the section opens', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ enhancerImageMaxPx: 2048, referenceImageMaxPx: 512 });
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(enhancerSize().textContent).toContain('2048 × 2048'));
    expect(referenceSize().textContent).toContain('512 × 512');
  });

  it('settings R14 a failed save shows the reason and the dropdown shows the stored value again', async () => {
    const test = await createTestStore();
    vi.spyOn(test.store, 'saveAppSettings').mockResolvedValue({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(referenceSize().textContent).toContain('1024 × 1024'));
    pick(referenceSize(), '512 × 512');
    expect(await screen.findByText('Browser storage is full.')).toBeTruthy();
    expect(referenceSize().textContent).toContain('1024 × 1024');
  });

  it('settings R5 a stored choice that is not in the list stays selected as "(not in the list)"', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ enhancer: { provider: 'openai', modelId: 'gone-model' } });
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().textContent).toBe('gone-model (not in the list)'));
  });

  it('settings R5 a failed save shows the reason and the dropdown shows the stored value again', async () => {
    const test = await createTestStore();
    vi.spyOn(test.store, 'saveAppSettings').mockResolvedValue({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.5 Flash Lite' }));
    expect(await screen.findByText('Browser storage is full.')).toBeTruthy();
    expect(dropdown().textContent).toContain('Gemini 3.8 Flash'); // back to the default: nothing was stored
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
    expect(optionLabels()).toEqual(['Gemini · Live Gemini']);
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
    expect(optionLabels()).toEqual(['Gemini · Gemini 3.5 Flash Lite', 'Gemini · Gemini 3.8 Flash']); // sorted by name within the provider group (generate R4)
  });

  it('settings R6 Refresh is busy while it runs and a second press is ignored', async () => {
    let finish: (value: Result<ProviderModelRecord[], ProviderError>) => void = () => undefined;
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
    let finish: (value: Result<ProviderModelRecord[], ProviderError>) => void = () => undefined;
    const { store, view } = await show({ discover: () => new Promise((resolve) => void (finish = resolve)) });
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).toBe('true'));
    view.unmount();
    finish({ ok: true, value: [model('gemini', 'g-late')] });
    await waitFor(async () => expect((await store.loadAppSettings()).catalog?.gemini.map((entry) => entry['id'])).toEqual(['g-late']));
  });

  it('settings R6 a refresh keeps running when the user goes to another section and back, and the section then shows its result', async () => {
    let finish: (value: Result<ProviderModelRecord[], ProviderError>) => void = () => undefined;
    const test = await createTestStore();
    const props = { store: test.store, vault: fakeVault(['gemini']), keysLoaded: true, discover: vi.fn<Discover>(() => new Promise((resolve) => void (finish = resolve))) };
    const view = render(<Host {...props} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).toBe('true'));
    view.rerender(<Host {...props} hidden />);
    view.rerender(<Host {...props} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ }).getAttribute('aria-busy')).toBe('true')); // still running, not startable again
    finish({ ok: true, value: [model('gemini', 'g-late', 'Late Gemini')] });
    await waitFor(() => expect(screen.getByText(/^Updated /)).toBeTruthy());
    expect(optionLabels()).toEqual(['Gemini · Late Gemini']);
    expect(props.discover).toHaveBeenCalledTimes(1);
  });

  it('settings R6 a refresh that finished while another section was shown is shown when the section returns', async () => {
    const test = await createTestStore();
    const props = { store: test.store, vault: fakeVault(['gemini']), keysLoaded: true, discover: vi.fn<Discover>(answers({ gemini: [model('gemini', 'g-away', 'Away Gemini')] })) };
    const view = render(<Host {...props} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    view.rerender(<Host {...props} hidden />);
    await waitFor(async () => expect((await test.store.loadAppSettings()).catalog?.gemini.map((entry) => entry['id'])).toEqual(['g-away']));
    view.rerender(<Host {...props} />);
    await waitFor(() => expect(screen.getByText(/^Updated /)).toBeTruthy());
    expect(optionLabels()).toEqual(['Gemini · Away Gemini']);
  });

  it('settings R5 a failed earlier save does not undo a later choice that was stored', async () => {
    const test = await createTestStore();
    const saves: ((result: SaveResult) => void)[] = [];
    vi.spyOn(test.store, 'saveAppSettings').mockImplementation(() => new Promise((resolve) => void saves.push(resolve)));
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.8 Flash' }));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.5 Flash Lite' }));
    saves[1]?.({ ok: true, value: undefined });
    saves[0]?.({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    await act(async () => undefined);
    expect(dropdown().textContent).toContain('Gemini 3.5 Flash Lite');
    expect(screen.queryByText('Browser storage is full.')).toBeNull();
  });

  it('settings R5 a failed latest save shows the last choice that was stored, not the one before it', async () => {
    const test = await createTestStore();
    const saves: ((result: SaveResult) => void)[] = [];
    vi.spyOn(test.store, 'saveAppSettings').mockImplementation(() => new Promise((resolve) => void saves.push(resolve)));
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.8 Flash' }));
    fireEvent.click(dropdown());
    fireEvent.click(screen.getByRole('option', { name: 'Gemini · Gemini 3.5 Flash Lite' }));
    saves[0]?.({ ok: true, value: undefined });
    saves[1]?.({ ok: false, error: { code: 'quota-exceeded', message: 'Browser storage is full.' } });
    expect(await screen.findByText('Browser storage is full.')).toBeTruthy();
    expect(dropdown().textContent).toContain('Gemini 3.8 Flash');
  });

  it('settings R6 the cached list is shown instead of the shipped table when the section opens', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ catalog: { fetchedAt: '2026-10-20T09:30:00.000Z', gemini: [model('gemini', 'g-cached', 'Cached Gemini') as unknown as Record<string, unknown>], openai: [] } });
    render(<Host store={test.store} vault={fakeVault(['gemini'])} keysLoaded discover={noDiscover} />);
    await waitFor(() => expect(dropdown().disabled).toBe(false));
    expect(optionLabels()).toEqual(['Gemini · Cached Gemini']);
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

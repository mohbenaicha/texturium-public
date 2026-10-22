// @vitest-environment jsdom
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startApp } from '../../src/app/startApp';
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

const buttonNamed = (name: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((button) => button.textContent === name) as HTMLButtonElement;

describe('App settings entry', () => {
  it('settings R1 the project list header has a Settings button that opens the API keys section', async () => {
    const { store } = await createTestStore();
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    await waitFor(() => expect(buttonNamed('Settings')).toBeTruthy());
    fireEvent.click(buttonNamed('Settings'));
    await waitFor(() => expect(root.querySelector('[data-testid="settings-view"]')?.getAttribute('data-section')).toBe('api-keys'));
    expect(window.location.hash).toBe('#/settings/api-keys');
  });

  it('settings R2 choosing a section in the navigation shows it', async () => {
    const { store } = await createTestStore();
    window.location.hash = '#/settings/api-keys';
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: store }) });
    });
    const link = [...root.querySelectorAll('a')].find((anchor) => anchor.textContent === 'Storage') as HTMLAnchorElement;
    window.location.hash = new URL(link.href).hash; // what following the link does
    await waitFor(() => expect(root.querySelector('[data-testid="settings-view"]')?.getAttribute('data-section')).toBe('storage'));
  });
});

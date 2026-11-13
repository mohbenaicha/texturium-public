// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startApp } from '../../src/app/startApp';
import { createFakeTauriInvoke } from '../support/storageDesktop/fakeTauriInvoke';
import { createMemoryRecordBridge } from '../support/storageDesktop/memoryRecordBridge';
import { createNodeFileBridge } from '../support/storageDesktop/nodeFileBridge';

let root: HTMLElement;
let stop: (() => void) | undefined;
let library: string;
let appdata: string;
const bridgeHolder = window as unknown as { __TAURI_INTERNALS__?: unknown };

beforeEach(async () => {
  root = document.createElement('div');
  document.body.append(root);
  window.location.hash = '';
  library = await mkdtemp(join(tmpdir(), 'start-lib-'));
  appdata = await mkdtemp(join(tmpdir(), 'start-data-'));
});

afterEach(async () => {
  act(() => stop?.());
  stop = undefined;
  root.remove();
  delete bridgeHolder.__TAURI_INTERNALS__;
  await rm(library, { recursive: true, force: true });
  await rm(appdata, { recursive: true, force: true });
});

describe('startApp in the desktop window (storage-backends R1, R9)', () => {
  it('R1 with the Tauri bridge present the app opens the desktop library and lands on the list', async () => {
    const fake = createFakeTauriInvoke({
      records: createMemoryRecordBridge(),
      library: createNodeFileBridge(library),
      appdata: createNodeFileBridge(appdata),
      libraryCommands: { library_open: () => 'D:\\Lib' },
    });
    bridgeHolder.__TAURI_INTERNALS__ = { invoke: fake.invoke };
    await act(async () => {
      stop = await startApp(root);
    });
    await waitFor(() => expect(root.querySelector('[data-testid="list-view"]')).not.toBeNull());
    expect(fake.calls.some((call) => call.command === 'library_open')).toBe(true);
    expect(fake.calls.some((call) => call.command === 'db_list')).toBe(true);
  });

  it('R9 when the desktop library cannot be opened the entry shows the reason and nothing else', async () => {
    const fake = createFakeTauriInvoke({
      records: createMemoryRecordBridge(),
      library: createNodeFileBridge(library),
      appdata: createNodeFileBridge(appdata),
      libraryCommands: {
        library_open: () => {
          throw { kind: 'busy', message: 'This library is in use by another copy of the app.' };
        },
      },
    });
    bridgeHolder.__TAURI_INTERNALS__ = { invoke: fake.invoke };
    await act(async () => {
      stop = await startApp(root);
    });
    expect(root.textContent).toContain('This library is in use by another copy of the app.');
    expect(root.querySelector('[data-testid="app-shell"]')).toBeNull();
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDesktopProjectApp } from '../../../src/app/desktop/openDesktopProjectApp';
import { createFakeTauriInvoke } from '../../support/storageDesktop/fakeTauriInvoke';
import { createMemoryRecordBridge } from '../../support/storageDesktop/memoryRecordBridge';
import { createNodeFileBridge } from '../../support/storageDesktop/nodeFileBridge';
import { sampleNewProject } from '../../projects/store/storeFixtures';

let library: string;
let appdata: string;
beforeEach(async () => {
  library = await mkdtemp(join(tmpdir(), 'app-lib-'));
  appdata = await mkdtemp(join(tmpdir(), 'app-data-'));
});
afterEach(async () => {
  await rm(library, { recursive: true, force: true });
  await rm(appdata, { recursive: true, force: true });
});

function fakeWith(openFails?: { kind: string; message: string }) {
  return createFakeTauriInvoke({
    records: createMemoryRecordBridge(),
    library: createNodeFileBridge(library),
    appdata: createNodeFileBridge(appdata),
    libraryCommands: {
      library_open: () => {
        if (openFails !== undefined) throw openFails;
        return 'D:\\Lib';
      },
    },
  });
}

describe('the projection app on the desktop backend (storage-backends R4, R1)', () => {
  it('R4 the same project store works over the desktop backend: create, list, load, delete', async () => {
    const opened = await openDesktopProjectApp({ invoke: fakeWith().invoke });
    if (!opened.ok) throw new Error('the store should have opened');
    const { store } = opened.value;
    const created = await store.createProject(sampleNewProject({ name: 'Statue' }));
    if (!created.ok) throw new Error(created.error.message);
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((summary) => summary.name)).toEqual(['Statue']);
    expect((await store.deleteProjects([created.value.id])).ok).toBe(true);
    const after = await store.listProjects();
    expect(after.ok && after.value).toEqual([]);
  });

  it('R10 the backends carry the storage location for the Storage section', async () => {
    const opened = await openDesktopProjectApp({ invoke: fakeWith().invoke });
    expect(opened.ok && opened.value.backends.location?.path).toBe('D:\\Lib');
  });

  it('R13 the backends carry the native Save and folder dialogs for the exports', async () => {
    const opened = await openDesktopProjectApp({ invoke: fakeWith().invoke });
    expect(opened.ok && typeof opened.value.backends.pickers?.showSaveFilePicker).toBe('function');
    expect(opened.ok && typeof opened.value.backends.pickers?.showDirectoryPicker).toBe('function');
  });

  it('R5 the key vault is the desktop one (vault.json in the app data folder), not the browser\'s IndexedDB', async () => {
    const fake = fakeWith();
    const opened = await openDesktopProjectApp({ invoke: fake.invoke });
    if (!opened.ok) throw new Error('the store should have opened');
    const { backends } = opened.value;
    expect(await backends.vaultStorage.load()).toBeNull();
    expect(fake.calls.some((call) => call.command === 'file_read_chunk' && (call.args as { root: string; path: string }).root === 'appdata' && (call.args as { path: string }).path === 'vault.json')).toBe(true);
  });

  it('R9 a library that cannot be opened is a storage-unavailable store error with the Rust message, so the entry shows it', async () => {
    const opened = await openDesktopProjectApp({ invoke: fakeWith({ kind: 'busy', message: 'This library is in use by another copy of the app.' }).invoke });
    expect(opened).toMatchObject({ ok: false, error: { code: 'storage-unavailable', message: 'This library is in use by another copy of the app.' } });
  });
});

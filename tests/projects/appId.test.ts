import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { acquireProjectLock } from '../../src/projects/lock/acquireProjectLock';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { openProjectsDatabase } from '../../src/projects/storage/indexedDbRecords';
import { createMemoryBlobStore } from '../../src/projects/storage/memoryBlobStore';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { openOpfsRoot } from '../../src/projects/storage/opfsBlobStore';
import { exportProjectZip } from '../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../src/projects/zip/importProjectZip';
import { createFakeLockManager } from './lock/fakeLockManager';
import { sampleNewProject } from './store/storeFixtures';
import { collectingSink, streamOf } from './zip/zipFixtures';

async function storeOn(factory: IDBFactory, appId?: string): Promise<ProjectStore> {
  const opened = await openProjectsDatabase(factory, appId);
  if (!opened.ok) throw new Error(opened.error.message);
  let counter = 0;
  const prefix = appId ?? 'default';
  return createBrowserProjectStore({ database: opened.value, blobs: createMemoryBlobStore(), newId: () => `${prefix}-${++counter}` });
}

async function databaseNames(factory: IDBFactory): Promise<string[]> {
  return (await factory.databases()).map((entry) => entry.name ?? '').sort();
}

describe('shared/materialgen-prep R8 R9 database names', () => {
  it('R8 with no appId the database is still called projects', async () => {
    const factory = new IDBFactory();
    await storeOn(factory);
    expect(await databaseNames(factory)).toEqual(['projects']);
  });

  it('R9 with an appId the database name carries it and the default name is not created', async () => {
    const factory = new IDBFactory();
    await storeOn(factory, 'mat-lab');
    expect(await databaseNames(factory)).toEqual(['app-mat-lab-projects']);
  });

  it('R13 a bad appId throws before anything is opened', async () => {
    const factory = new IDBFactory();
    await expect(openProjectsDatabase(factory, '1bad')).rejects.toThrow(/1 to 32 letters, digits or hyphens/);
    expect(await databaseNames(factory)).toEqual([]);
  });
});

describe('shared/materialgen-prep R10 stores do not see each other', () => {
  it('R10 projects made in one appId are not listed by another appId or by the default store', async () => {
    const factory = new IDBFactory();
    const alpha = await storeOn(factory, 'alpha');
    const beta = await storeOn(factory, 'beta');
    const plain = await storeOn(factory);
    const made = await alpha.createProject(sampleNewProject({ name: 'only in alpha' }));
    expect(made.ok).toBe(true);
    const list = async (store: ProjectStore): Promise<string[]> => {
      const result = await store.listProjects();
      return result.ok ? result.value.map((project) => project.name) : ['FAILED'];
    };
    expect(await list(alpha)).toEqual(['only in alpha']);
    expect(await list(beta)).toEqual([]);
    expect(await list(plain)).toEqual([]);
  });

  it('R10 the blob folder is named by appId and the default folder is left alone', async () => {
    const asked: string[] = [];
    const folder = { getDirectoryHandle: vi.fn(async (name: string) => (asked.push(name), { name } as unknown as FileSystemDirectoryHandle)) };
    const origin = async () => folder as unknown as FileSystemDirectoryHandle;
    await openOpfsRoot('alpha', origin);
    await openOpfsRoot(undefined, origin);
    expect(asked).toEqual(['app-alpha-projects', 'projects']);
  });

  it('R10 a project lock of one appId does not block the same project id in another or in the default store', async () => {
    const locks = createFakeLockManager();
    const first = await acquireProjectLock('p1', locks, 'alpha');
    const second = await acquireProjectLock('p1', locks, 'beta');
    const plain = await acquireProjectLock('p1', locks);
    const again = await acquireProjectLock('p1', locks, 'alpha');
    expect([first.held, second.held, plain.held, again.held]).toEqual([true, true, true, false]);
    expect(locks.requested).toEqual(['alpha:project:p1', 'beta:project:p1', 'project:p1', 'alpha:project:p1']);
  });
});

describe('shared/materialgen-prep R12 zips are tied to their app', () => {
  async function exportedBytes(appId?: string): Promise<Uint8Array> {
    const factory = new IDBFactory();
    const store = await storeOn(factory, appId);
    const made = await store.createProject(sampleNewProject());
    if (!made.ok) throw new Error(made.error.message);
    const out = collectingSink();
    const result = await exportProjectZip(store, made.value.id, out.sink, undefined, appId === undefined ? {} : { appId });
    expect(result.ok).toBe(true);
    return out.bytes();
  }
  const rejection = async (store: ProjectStore, bytes: Uint8Array, appId?: string): Promise<string | null> => {
    const result = await importProjectZip(store, streamOf(bytes), undefined, appId === undefined ? {} : { appId });
    return result.ok ? null : result.error.message;
  };

  it('R12 a zip with an appId is imported by the same appId', async () => {
    const bytes = await exportedBytes('alpha');
    const target = await storeOn(new IDBFactory(), 'alpha');
    expect(await rejection(target, bytes, 'alpha')).toBeNull();
  });

  it('R12 a zip with an appId is refused by a store with no appId and by another appId', async () => {
    const bytes = await exportedBytes('alpha');
    expect(await rejection(await storeOn(new IDBFactory()), bytes)).toBe('This zip was not made by Texture Lab.');
    expect(await rejection(await storeOn(new IDBFactory(), 'beta'), bytes, 'beta')).toBe('This zip was not made by this app.');
  });

  it('R8 a zip written by the code before this change (tests/fixtures/legacy/project.zip) is still imported', async () => {
    const legacy = new Uint8Array(readFileSync(path.resolve(__dirname, '../fixtures/legacy/project.zip')));
    expect(await rejection(await storeOn(new IDBFactory()), legacy)).toBeNull();
  });

  it('R8 R12 a zip with no appId is imported with no appId and refused by an appId', async () => {
    const bytes = await exportedBytes();
    expect(await rejection(await storeOn(new IDBFactory()), bytes)).toBeNull();
    expect(await rejection(await storeOn(new IDBFactory(), 'alpha'), bytes, 'alpha')).toBe('This zip was not made by this app.');
  });
});

describe('shared/materialgen-prep R14 call sites that omit the appId', () => {
  it('R14 openBrowserProjectStore still opens with no argument (no IndexedDB here: a clear failure, not a throw)', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const result = await openBrowserProjectStore();
    expect(result.ok).toBe(false);
    vi.unstubAllGlobals();
  });
});

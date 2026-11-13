import 'fake-indexeddb/auto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll } from 'vitest';
import { createDesktopRecordEngine } from '../../src/storage-desktop/DesktopRecordEngine';
import { createDesktopBlobStore } from '../../src/storage-desktop/desktopBlobStore';
import { createDesktopProjectsDatabase } from '../../src/storage-desktop/createDesktopProjectsDatabase';
import { createMemoryBlobStore } from '../../src/projects/storage/memoryBlobStore';
import { openProjectsDatabase } from '../../src/projects/storage/indexedDbRecords';
import { createMemoryRecordBridge } from '../support/storageDesktop/memoryRecordBridge';
import { createNodeFileBridge } from '../support/storageDesktop/nodeFileBridge';
import { describeProjectStoreContract } from './projectStoreContract';

const folders: string[] = [];
afterAll(async () => void (await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))));

describeProjectStoreContract('browser (fake IndexedDB, in-memory blobs)', async () => {
  const opened = await openProjectsDatabase(new IDBFactory());
  if (!opened.ok) throw new Error(opened.error.message);
  return { database: opened.value, blobs: createMemoryBlobStore() };
});

describeProjectStoreContract('desktop (record engine, real folder)', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'contract-library-'));
  folders.push(folder);
  return { database: createDesktopProjectsDatabase(createDesktopRecordEngine(createMemoryRecordBridge())), blobs: createDesktopBlobStore(createNodeFileBridge(folder)) };
});

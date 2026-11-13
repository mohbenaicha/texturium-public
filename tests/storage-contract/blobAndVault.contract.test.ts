import 'fake-indexeddb/auto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, describe, it } from 'vitest';
import { createIndexedDbVaultStorage } from '../../src/keys';
import { createMemoryBlobStore } from '../../src/projects/storage/memoryBlobStore';
import { createDesktopBlobStore } from '../../src/storage-desktop/desktopBlobStore';
import { createDesktopVaultStorage } from '../../src/storage-desktop/desktopVaultStorage';
import { createNodeFileBridge } from '../support/storageDesktop/nodeFileBridge';
import { createMemoryVaultStorage } from '../keys/memoryVaultStorage';
import { describeVaultStorageContract } from '../keys/vaultStorageContract';
import { blobStoreContract } from '../projects/storage/blobStoreContract';

const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));
const freshFolder = (): string => {
  const folder = mkdtempSync(join(tmpdir(), 'contract-files-'));
  folders.push(folder);
  return folder;
};

describe('blob store contract (storage-backends R4, R16)', () => {
  const backends = [
    ['memory', () => createMemoryBlobStore()],
    ['desktop (real folder)', () => createDesktopBlobStore(createNodeFileBridge(freshFolder()))],
  ] as const;
  for (const [name, make] of backends) {
    for (const contractCase of blobStoreContract) it(`${name}: ${contractCase.name}`, () => contractCase.run(make()));
  }
});

describeVaultStorageContract('memory', createMemoryVaultStorage);
describeVaultStorageContract('IndexedDB', () => createIndexedDbVaultStorage(new IDBFactory()));
describeVaultStorageContract('desktop (vault.json)', () => createDesktopVaultStorage(createNodeFileBridge(freshFolder())));

import { createOpfsBlobStore } from '../../../src/projects/storage/opfsBlobStore';
import { blobStoreContract } from './blobStoreContract';

// Each run gets its own root folder inside OPFS, so cases never see each other's blobs.
async function freshStore(): Promise<{ store: ReturnType<typeof createOpfsBlobStore>; cleanup: () => Promise<void> }> {
  const root = await navigator.storage.getDirectory();
  const name = `blob-test-${crypto.randomUUID()}`;
  const folder = await root.getDirectoryHandle(name, { create: true });
  return {
    store: createOpfsBlobStore(folder),
    cleanup: () => root.removeEntry(name, { recursive: true }),
  };
}

interface QuotaOutcome {
  code: string | null;
  previousIntact: boolean;
  nextWriteWorks: boolean;
}

const harness = {
  caseNames: blobStoreContract.map((contractCase) => contractCase.name),

  async runCase(name: string): Promise<string | null> {
    const contractCase = blobStoreContract.find((candidate) => candidate.name === name);
    if (!contractCase) return `no such case: ${name}`;
    const { store, cleanup } = await freshStore();
    try {
      await contractCase.run(store);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      await cleanup();
    }
  },

  // Makes the browser refuse the next write with a QuotaExceededError, as a full disk would.
  async runQuotaFailure(): Promise<QuotaOutcome> {
    const { store, cleanup } = await freshStore();
    try {
      await store.put('p', 'model.glb', new Blob([new Uint8Array([1, 2, 3])]));
      const original = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
        const writable = await original.call(this, options);
        writable.write = () => Promise.reject(new DOMException('disk full', 'QuotaExceededError'));
        return writable;
      };
      let failed: Awaited<ReturnType<typeof store.put>>;
      try {
        failed = await store.put('p', 'model.glb', new Blob([new Uint8Array([9, 9, 9, 9])]));
      } finally {
        FileSystemFileHandle.prototype.createWritable = original;
      }
      const kept = await store.get('p', 'model.glb');
      const keptBytes = kept ? Array.from(new Uint8Array(await kept.arrayBuffer())) : null;
      const next = await store.put('p', 'other.bin', new Blob([new Uint8Array([4])]));
      return {
        code: failed.ok ? null : failed.error.code,
        previousIntact: JSON.stringify(keptBytes) === '[1,2,3]',
        nextWriteWorks: next.ok,
      };
    } finally {
      await cleanup();
    }
  },
};

declare global {
  interface Window {
    opfsHarness: typeof harness;
  }
}
window.opfsHarness = harness;

import { describe, expect, it } from 'vitest';
import { createOpfsBlobStore } from '../../../src/projects/storage/opfsBlobStore';

// A just-enough in-memory folder tree standing in for the browser's file system; the real one is covered by the Playwright contract run.
class FakeFolder {
  readonly folders = new Map<string, FakeFolder>();
  readonly files = new Map<string, { bytes: Blob }>();
  failWritesWith: string | undefined;

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeFolder> {
    let folder = this.folders.get(name);
    if (!folder) {
      if (!options?.create) throw new DOMException('missing', 'NotFoundError');
      folder = new FakeFolder();
      folder.failWritesWith = this.failWritesWith;
      this.folders.set(name, folder);
    }
    return folder;
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    let entry = this.files.get(name);
    if (!entry) {
      if (!options?.create) throw new DOMException('missing', 'NotFoundError');
      entry = { bytes: new Blob([]) };
      this.files.set(name, entry);
    }
    const stored = entry;
    return {
      getFile: async () => stored.bytes,
      createWritable: async () => {
        if (this.failWritesWith) throw new DOMException('no room', this.failWritesWith);
        let pending = stored.bytes;
        return { write: async (blob: Blob) => void (pending = blob), close: async () => void (stored.bytes = pending), abort: async () => undefined };
      },
    };
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.files.delete(name) && !this.folders.delete(name)) throw new DOMException('missing', 'NotFoundError');
  }

  async *entries(): AsyncGenerator<[string, { kind: string }]> {
    for (const name of this.folders.keys()) yield [name, Object.assign(this.folders.get(name) as FakeFolder, { kind: 'directory' })];
    for (const name of this.files.keys()) yield [name, { kind: 'file' }];
  }
}

const blobOf = (...values: number[]): Blob => new Blob([new Uint8Array(values)]);

describe('OPFS blob store failures', () => {
  it('R1 a failed write to a new key leaves no empty file behind, so it is not read or listed', async () => {
    const root = new FakeFolder();
    const store = createOpfsBlobStore(root as unknown as FileSystemDirectoryHandle);
    await store.put('project-a', 'sets/s1/bake-a.png', blobOf(1)); // makes the folders
    (await root.getDirectoryHandle('project-a')).failWritesWith = undefined;
    const setFolder = await (await root.getDirectoryHandle('project-a')).getDirectoryHandle('sets').then((sets) => sets.getDirectoryHandle('s1'));
    setFolder.failWritesWith = 'QuotaExceededError';
    const failed = await store.put('project-a', 'sets/s1/bake-b.png', blobOf(2));
    expect(!failed.ok && failed.error.code).toBe('quota-exceeded');
    expect(await store.list('project-a')).toEqual(['sets/s1/bake-a.png']);
    expect(await store.get('project-a', 'sets/s1/bake-b.png')).toBeNull();
  });

  it('R1 a failed write over an existing key keeps the old file', async () => {
    const root = new FakeFolder();
    const store = createOpfsBlobStore(root as unknown as FileSystemDirectoryHandle);
    await store.put('project-a', 'model.glb', blobOf(7));
    (await root.getDirectoryHandle('project-a')).failWritesWith = 'QuotaExceededError';
    const failed = await store.put('project-a', 'model.glb', blobOf(8, 8));
    expect(!failed.ok && failed.error.code).toBe('quota-exceeded');
    const kept = await store.get('project-a', 'model.glb');
    expect(kept && Array.from(new Uint8Array(await kept.arrayBuffer()))).toEqual([7]);
  });
});

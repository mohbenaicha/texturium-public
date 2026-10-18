import { describe, expect, it } from 'vitest';
import { createMemoryBlobStore } from '../../../src/projects/storage/memoryBlobStore';
import { blobStoreContract } from './blobStoreContract';

describe('memory BlobStore: shared contract', () => {
  for (const contractCase of blobStoreContract) {
    it(contractCase.name, async () => {
      await contractCase.run(createMemoryBlobStore());
    });
  }
});

describe('memory BlobStore: failing writes', () => {
  it('R1 a write that fails with quota-exceeded reports it and leaves the previous blob readable', async () => {
    const store = createMemoryBlobStore();
    await store.put('p', 'model.glb', new Blob([new Uint8Array([1, 2, 3])]));
    store.failNextWrite('quota-exceeded');
    const result = await store.put('p', 'model.glb', new Blob([new Uint8Array([9, 9, 9, 9])]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('quota-exceeded');
    const kept = await store.get('p', 'model.glb');
    expect(Array.from(new Uint8Array(await kept!.arrayBuffer()))).toEqual([1, 2, 3]);
  });

  it('R1 only the next write fails; the one after succeeds', async () => {
    const store = createMemoryBlobStore();
    store.failNextWrite('storage-unavailable');
    const failed = await store.put('p', 'a.bin', new Blob([new Uint8Array([1])]));
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('storage-unavailable');
    expect((await store.get('p', 'a.bin'))).toBeNull();
    const retried = await store.put('p', 'a.bin', new Blob([new Uint8Array([1])]));
    expect(retried.ok).toBe(true);
  });

  it('R1 a stored blob is a copy: changing the original array afterwards does not change what is stored', async () => {
    const store = createMemoryBlobStore();
    const bytes = new Uint8Array([5, 6, 7]);
    await store.put('p', 'a.bin', new Blob([bytes]));
    bytes[0] = 0;
    const back = await store.get('p', 'a.bin');
    expect(Array.from(new Uint8Array(await back!.arrayBuffer()))).toEqual([5, 6, 7]);
  });
});

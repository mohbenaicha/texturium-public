import { describe, expect, it, vi } from 'vitest';
import { createStorageOperations, isStorageLow, type StorageManagerLike } from '../../../src/projects/storage/storageHealth';

const MIB = 1024 * 1024;

describe('requestPersistence', () => {
  it('R2 it is true without asking again when the browser already keeps the storage', async () => {
    const persist = vi.fn(async () => true);
    const storage: StorageManagerLike = { persisted: async () => true, persist };
    expect(await createStorageOperations(storage).requestPersistence()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('R2 it asks the browser when storage is not yet kept, and passes the answer on', async () => {
    expect(await createStorageOperations({ persisted: async () => false, persist: async () => true }).requestPersistence()).toBe(true);
    expect(await createStorageOperations({ persisted: async () => false, persist: async () => false }).requestPersistence()).toBe(false);
  });

  it('R2 it asks even when the browser cannot say whether storage is already kept', async () => {
    expect(await createStorageOperations({ persist: async () => true }).requestPersistence()).toBe(true);
  });

  it('R2 a refused request is remembered: asking again does not call persist again', async () => {
    const persist = vi.fn(async () => false);
    const operations = createStorageOperations({ persisted: async () => false, persist });
    expect(await operations.requestPersistence()).toBe(false);
    expect(await operations.requestPersistence()).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('R2 a call that throws is not remembered: the next ask tries again', async () => {
    const persist = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(true);
    const operations = createStorageOperations({ persisted: async () => false, persist });
    expect(await operations.requestPersistence()).toBe(false);
    expect(await operations.requestPersistence()).toBe(true);
  });

  it('R2 a browser with no storage API, or a call that throws, gives false', async () => {
    expect(await createStorageOperations(undefined).requestPersistence()).toBe(false);
    expect(await createStorageOperations({}).requestPersistence()).toBe(false);
    expect(await createStorageOperations({ persisted: async () => false, persist: async () => Promise.reject(new Error('no')) }).requestPersistence()).toBe(false);
  });
});

describe('estimateStorage', () => {
  it('R2 it reports bytes used and the quota', async () => {
    const storage: StorageManagerLike = { estimate: async () => ({ usage: 5 * MIB, quota: 100 * MIB }) };
    expect(await createStorageOperations(storage).estimateStorage()).toEqual({ usedBytes: 5 * MIB, quotaBytes: 100 * MIB });
  });

  it('R2 it is null when the browser cannot say: no API, a throw, no quota or a quota of zero', async () => {
    expect(await createStorageOperations(undefined).estimateStorage()).toBeNull();
    expect(await createStorageOperations({}).estimateStorage()).toBeNull();
    expect(await createStorageOperations({ estimate: async () => Promise.reject(new Error('no')) }).estimateStorage()).toBeNull();
    expect(await createStorageOperations({ estimate: async () => ({ usage: 5 }) }).estimateStorage()).toBeNull();
    expect(await createStorageOperations({ estimate: async () => ({ usage: 0, quota: 0 }) }).estimateStorage()).toBeNull();
  });

  it('R2 a missing usage counts as zero', async () => {
    expect(await createStorageOperations({ estimate: async () => ({ quota: 10 * MIB }) }).estimateStorage()).toEqual({ usedBytes: 0, quotaBytes: 10 * MIB });
  });
});

describe('isStorageLow', () => {
  const GIB = 1024 * MIB;
  it('R2 it is low when less than 200 MiB is free', () => {
    expect(isStorageLow({ usedBytes: 1000 * GIB - 199 * MIB, quotaBytes: 1000 * GIB })).toBe(true);
    expect(isStorageLow({ usedBytes: 100 * GIB, quotaBytes: 1000 * GIB })).toBe(false);
    expect(isStorageLow({ usedBytes: 1000 * GIB - 200 * MIB, quotaBytes: 1000 * GIB })).toBe(true); // 90% used as well
    expect(isStorageLow({ usedBytes: 2 * GIB - 200 * MIB, quotaBytes: 2 * GIB })).toBe(true);
    expect(isStorageLow({ usedBytes: 0, quotaBytes: 150 * MIB })).toBe(true); // a small quota is low from the start
  });

  it('R2 it is low when 90% or more of the quota is used, even with plenty of space free', () => {
    expect(isStorageLow({ usedBytes: 90 * GIB, quotaBytes: 100 * GIB })).toBe(true);
    expect(isStorageLow({ usedBytes: 89 * GIB, quotaBytes: 100 * GIB })).toBe(false);
  });

  it('R2 an estimate that cannot be read is never low, and overuse is low', () => {
    expect(isStorageLow(null)).toBe(false);
    expect(isStorageLow({ usedBytes: 11 * GIB, quotaBytes: 10 * GIB })).toBe(true);
  });
});

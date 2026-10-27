import { describe, expect, it, vi } from 'vitest';
import { runDeleteSet } from '../../../src/app/host/deleteSetFlow';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import { storeFailure } from '../../../src/projects/storeError';

describe('runDeleteSet (mode R35)', () => {
  it('R35 asks the store to delete the set, with the project that lists it, and returns no failure when it did', async () => {
    const deleteSet = vi.fn<ProjectStore['deleteSet']>(async () => ({ ok: true, value: undefined }));
    expect(await runDeleteSet('set-1', 'p1', { deleteSet })).toBeNull();
    expect(deleteSet).toHaveBeenCalledWith('set-1', 'p1');
  });

  it('R35 returns the store failure as a storage error with its message', async () => {
    const deleteSet = vi.fn(async () => storeFailure('storage-unavailable', 'The disk is not available.'));
    expect(await runDeleteSet('set-1', 'p1', { deleteSet })).toMatchObject({ category: 'storage-failed', message: 'The disk is not available.', retryable: true });
  });
});

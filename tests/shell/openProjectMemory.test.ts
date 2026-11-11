import { describe, expect, it } from 'vitest';
import { forgetOpenProject, rememberOpenProject } from '../../src/shell/openProjectMemory';
import { createTestStore } from '../projects/store/storeFixtures';

describe('open project memory', () => {
  it('R5 remembering a project makes it the last-open one', async () => {
    const { store } = await createTestStore();
    await rememberOpenProject(store, 'id-3');
    expect((await store.loadAppSettings()).lastOpenProjectId).toBe('id-3');
  });

  it('R5 forgetting clears the last-open project so the next start opens the list', async () => {
    const { store } = await createTestStore();
    await rememberOpenProject(store, 'id-3');
    await forgetOpenProject(store);
    expect((await store.loadAppSettings()).lastOpenProjectId).toBeNull();
  });
});

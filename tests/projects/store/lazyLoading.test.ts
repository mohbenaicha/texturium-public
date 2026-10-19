import { describe, expect, it, vi } from 'vitest';
import { storeWithFullProject } from '../zip/zipFixtures';

async function spiedStore() {
  const test = await storeWithFullProject();
  const get = vi.spyOn(test.blobs, 'get');
  return { ...test, get, keysRead: () => get.mock.calls.map(([, key]) => key) };
}

describe('lazy loading', () => {
  it('R10 the spy sees a blob read, so the cases below mean something', async () => {
    const { store, projectId, keysRead } = await spiedStore();
    await store.readBlob(projectId, 'model.glb');
    expect(keysRead()).toEqual(['model.glb']);
  });

  it('R10 listing the projects reads no files', async () => {
    const { store, get } = await spiedStore();
    const listed = await store.listProjects();
    expect(listed.ok && listed.value).toHaveLength(1);
    expect(get).not.toHaveBeenCalled();
  });

  it('R10 opening a project reads its record only, with no file and no set loaded', async () => {
    const { store, projectId, get } = await spiedStore();
    const loadSet = vi.spyOn(store, 'loadSet');
    const loaded = await store.loadProject(projectId);
    expect(loaded.ok && loaded.value.setIds).toEqual(['set-1', 'set-2']); // the sets are named, not loaded
    expect(get).not.toHaveBeenCalled();
    expect(loadSet).not.toHaveBeenCalled();
  });

  it('R10 a set record and its brush tiles come from the records, not from files', async () => {
    const { store, get } = await spiedStore();
    expect((await store.loadSet('set-1')).ok).toBe(true);
    expect((await store.loadBrushTiles('set-1')).ok).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it('R10 a thumbnail comes from the records and reads no file', async () => {
    const { store, projectId, get } = await spiedStore();
    expect(await store.loadThumbnail(projectId)).not.toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});

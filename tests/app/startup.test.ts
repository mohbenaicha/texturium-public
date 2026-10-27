import { describe, expect, it } from 'vitest';
import { decideStartup } from '../../src/app/startup';
import { createTestStore, sampleNewProject } from '../projects/store/storeFixtures';

async function storeWithProjects() {
  const test = await createTestStore();
  await test.store.createProject(sampleNewProject({ name: 'One' }));
  await test.store.createProject(sampleNewProject({ name: 'Two' }));
  return test;
}

describe('startup landing', () => {
  it('R5 with a last-open project the app opens it and puts its id in the address', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    expect(await decideStartup('', store)).toEqual({ route: { view: 'project', id: 'id-2' }, replaceHash: '#/p/id-2', notice: null });
    expect(await decideStartup('#/', store)).toMatchObject({ route: { view: 'project', id: 'id-2' }, replaceHash: '#/p/id-2' });
  });

  it('R5 R6 an explicit list address stays on the list even when a project was last open', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    expect(await decideStartup('#/projects', store)).toEqual({ route: { view: 'list' }, replaceHash: null, notice: null });
  });

  it('R5 after the project is closed (last-open cleared) the app opens the list at its own address', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    await store.saveAppSettings({ lastOpenProjectId: null });
    expect(await decideStartup('', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: null });
    expect(await decideStartup('#/', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: null });
  });

  it('R5 with no history at all the app opens the list at its own address', async () => {
    const { store } = await storeWithProjects();
    expect(await decideStartup('', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: null });
  });

  it('R5 a last-open project that was deleted opens the list and is forgotten', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-1' });
    await store.deleteProjects(['id-1']);
    expect(await decideStartup('', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: null });
    expect((await store.loadAppSettings()).lastOpenProjectId).toBeNull();
  });

  it('R15 an address the app cannot read lands on the list with an unknown-address notice and a clean address', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    for (const hash of ['#/nonsense', '#/p/..', '#/projects/abc']) {
      expect(await decideStartup(hash, store), hash).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: 'address-unknown' });
    }
    expect((await store.loadAppSettings()).lastOpenProjectId).toBe('id-2'); // an odd address is not an explicit close
  });

  it('R6 a project in the address opens that project, whatever the last-open setting says', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    expect(await decideStartup('#/p/id-1', store)).toEqual({ route: { view: 'project', id: 'id-1' }, replaceHash: null, notice: null });
  });

  it('R6 a settings address stays on settings even when a project was last open', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-2' });
    expect(await decideStartup('#/settings/storage', store)).toEqual({ route: { view: 'settings', section: 'storage' }, replaceHash: null, notice: null });
  });

  it('R6 R15 an address for a deleted project shows the list with a not-found notice and a clean address', async () => {
    const { store } = await storeWithProjects();
    await store.saveAppSettings({ lastOpenProjectId: 'id-1' });
    expect(await decideStartup('#/p/ghost', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: 'project-not-found' });
    expect((await store.loadAppSettings()).lastOpenProjectId).toBe('id-1'); // a different project: still remembered
    await store.deleteProjects(['id-1']);
    expect(await decideStartup('#/p/id-1', store)).toEqual({ route: { view: 'list' }, replaceHash: '#/projects', notice: 'project-not-found' });
    expect((await store.loadAppSettings()).lastOpenProjectId).toBeNull();
  });

  it('R6 a project that exists but cannot be read is still opened so the project view can explain why', async () => {
    const { store, database } = await storeWithProjects();
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...loaded.value, schemaVersion: 99 }));
    expect(await decideStartup('#/p/id-1', store)).toEqual({ route: { view: 'project', id: 'id-1' }, replaceHash: null, notice: null });
    await store.saveAppSettings({ lastOpenProjectId: 'id-1' });
    expect(await decideStartup('', store)).toMatchObject({ route: { view: 'project', id: 'id-1' } });
  });
});

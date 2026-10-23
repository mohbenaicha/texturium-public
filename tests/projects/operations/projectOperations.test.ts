import { describe, expect, it } from 'vitest';
import { createProjectOperations } from '../../../src/projects/operations/projectOperations';
import { createSetOperations } from '../../../src/projects/operations/setOperations';
import { blobBytes, bytes, sampleNewProject, sampleNewSet } from '../store/storeFixtures';
import { createOperationsTest, createOperationsTestWithProject } from './operationsFixtures';

describe('createProject', () => {
  it('projects R9 stores the model and textures under the new id and lists a record that points to exactly those files', async () => {
    const { context, blobs } = await createOperationsTest();
    const created = await createProjectOperations(context).createProject(sampleNewProject({ name: '  Helmet  ' }));
    if (!created.ok) throw new Error('create failed');
    expect(created.value).toMatchObject({ id: 'op-1', name: 'Helmet', modelBlobKey: 'model.glb', setIds: [], createdAt: '2026-10-18T10:00:00.000Z', updatedAt: '2026-10-18T10:00:00.000Z' });
    expect(created.value.textures.map((texture) => [texture.channel, texture.source])).toEqual([
      ['albedo', 'file'],
      ['normal', 'file'],
    ]);
    expect(await blobs.list('op-1')).toEqual(['model.glb', ...created.value.textures.map((texture) => texture.blobKey)].sort());
    expect(await blobBytes(await blobs.get('op-1', 'model.glb'))).toEqual([1, 2, 3, 4]);
  });

  it('projects R9 a project with no textures is created with the model alone', async () => {
    const { context, blobs } = await createOperationsTest();
    const created = await createProjectOperations(context).createProject(sampleNewProject({ textures: [] }));
    expect(created.ok && created.value.textures).toEqual([]);
    expect(await blobs.list('op-1')).toEqual(['model.glb']);
  });

  it('projects R9 a bad name is refused before any id is drawn or any file is written', async () => {
    const { context, blobs } = await createOperationsTest();
    const refused = await createProjectOperations(context).createProject(sampleNewProject({ name: '   ' }));
    expect(refused).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await blobs.list('op-1')).toEqual([]);
    const next = await createProjectOperations(context).createProject(sampleNewProject());
    expect(next.ok && next.value.id).toBe('op-1');
  });

  it('projects R1 a failure after some files were written removes them again and lists no project', async () => {
    const { context, blobs } = await createOperationsTest();
    const put = blobs.put.bind(blobs);
    let writes = 0;
    blobs.put = async (projectId, key, blob) => (++writes === 2 ? { ok: false, error: { code: 'quota-exceeded', message: 'full' } } : put(projectId, key, blob));
    const projects = createProjectOperations(context);
    const failed = await projects.createProject(sampleNewProject());
    expect(failed).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
    expect(await blobs.list('op-1')).toEqual([]);
    expect(await projects.listProjects()).toEqual({ ok: true, value: [] });
  });
});

describe('saveProject and replaceProjectModel', () => {
  it('projects R3 saving keeps the set ids, textures, model and thumbnail marker the store owns and takes the edited settings', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    await createSetOperations(context).saveSet(projectId, sampleNewSet('set-1'));
    await projects.saveThumbnail(projectId, bytes(1));
    const stored = await projects.loadProject(projectId);
    if (!stored.ok) throw new Error('load failed');
    const edited = { ...stored.value, generate: { ...stored.value.generate, prompt: 'new prompt' }, setIds: [], textures: [], modelBlobKey: 'other.glb' };
    delete edited.thumbnailKey;
    expect(await projects.saveProject(edited)).toEqual({ ok: true, value: undefined });
    const after = await projects.loadProject(projectId);
    expect(after.ok && after.value.generate.prompt).toBe('new prompt');
    expect(after.ok && after.value.setIds).toEqual(['set-1']);
    expect(after.ok && after.value.textures).toHaveLength(2);
    expect(after.ok && after.value.modelBlobKey).toBe('model.glb');
    expect(after.ok && after.value.thumbnailKey).toBe('thumbnail.jpg');
  });

  it('projects R8 renaming trims the name and moves the project to the top, and a refused name leaves the stored one', async () => {
    const { context, projectId, advance } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    advance(30);
    expect(await projects.renameProject(projectId, '  Visor  ')).toEqual({ ok: true, value: undefined });
    const renamed = await projects.loadProject(projectId);
    expect(renamed.ok && [renamed.value.name, renamed.value.updatedAt]).toEqual(['Visor', '2026-10-18T10:00:30.000Z']);
    expect(await projects.renameProject(projectId, 'x'.repeat(121))).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await projects.renameProject('nope', 'Fine')).toMatchObject({ ok: false, error: { code: 'not-found' } });
    const kept = await projects.loadProject(projectId);
    expect(kept.ok && kept.value.name).toBe('Visor');
  });

  it('projects R3 replacing the model keeps the baked textures and drops the file textures of the old model', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveBake('set-1', bytes(1), 512);
    const mesh = { id: 'mesh-2', name: 'unwrapped', vertexCount: 5, triangleCount: 3, uvSource: 'generated' as const };
    expect(await projects.replaceProjectModel(projectId, { modelBlobKey: 'model-op-9.glb', mesh })).toEqual({ ok: true, value: undefined });
    const after = await projects.loadProject(projectId);
    expect(after.ok && after.value.modelBlobKey).toBe('model-op-9.glb');
    expect(after.ok && after.value.mesh).toEqual(mesh);
    expect(after.ok && after.value.textures.map((texture) => texture.source)).toEqual(['baked']);
  });
});

describe('deleting projects', () => {
  it('projects R8 reports progress once per project in order and leaves projects that were not named', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const second = await projects.createProject(sampleNewProject({ name: 'Second' }));
    const third = await projects.createProject(sampleNewProject({ name: 'Third' }));
    if (!second.ok || !third.ok) throw new Error('create failed');
    const progress: [number, number][] = [];
    expect(await projects.deleteProjects([projectId, third.value.id], (done, total) => progress.push([done, total]))).toEqual({ ok: true, value: undefined });
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
    const listed = await projects.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual([second.value.id]);
  });

  it('projects R8 deleting nothing succeeds without progress, and a failure stops the batch at that project', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const second = await projects.createProject(sampleNewProject({ name: 'Second' }));
    if (!second.ok) throw new Error('create failed');
    let calls = 0;
    expect(await projects.deleteProjects([], () => calls++)).toEqual({ ok: true, value: undefined });
    expect(calls).toBe(0);
    blobs.deleteProject = async () => ({ ok: false, error: { code: 'storage-unavailable', message: 'disk error' } });
    const failed = await projects.deleteProjects([projectId, second.value.id], () => calls++);
    expect(failed).toMatchObject({ ok: false, error: { code: 'storage-unavailable' } });
    expect(calls).toBe(0);
    const listed = await projects.listProjects();
    expect(listed.ok && listed.value).toHaveLength(2);
  });

  it('projects R8 deleting a project also removes its sets and thumbnail', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await projects.saveThumbnail(projectId, bytes(1, 2));
    await projects.deleteProjects([projectId]);
    expect((await sets.loadSet('set-1')).ok).toBe(false);
    expect(await projects.loadThumbnail(projectId)).toBeNull();
    expect((await projects.loadProject(projectId)).ok).toBe(false);
  });
});

describe('thumbnails and files', () => {
  it('projects R7 a thumbnail loads back, setting the marker once, without moving the project in the list', async () => {
    const { context, projectId, advance } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    advance(300);
    expect(await projects.saveThumbnail(projectId, bytes(9, 9))).toEqual({ ok: true, value: undefined });
    expect(await blobBytes(await projects.loadThumbnail(projectId))).toEqual([9, 9]);
    const after = await projects.loadProject(projectId);
    expect(after.ok && [after.value.thumbnailKey, after.value.updatedAt]).toEqual(['thumbnail.jpg', '2026-10-18T10:00:00.000Z']);
    await projects.saveThumbnail(projectId, bytes(5));
    expect(await blobBytes(await projects.loadThumbnail(projectId))).toEqual([5]);
  });

  it('projects R7 a thumbnail for an unknown project is not-found and loads as null', async () => {
    const { context } = await createOperationsTest();
    const projects = createProjectOperations(context);
    expect(await projects.saveThumbnail('nope', bytes(1))).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(await projects.loadThumbnail('nope')).toBeNull();
  });

  it('projects R10 a file that cannot be read gives null instead of an error, and written files read back', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    expect(await projects.writeBlob(projectId, 'refs/a.png', bytes(3))).toEqual({ ok: true, value: undefined });
    expect(await blobBytes(await projects.readBlob(projectId, 'refs/a.png'))).toEqual([3]);
    expect(await projects.readBlob(projectId, 'refs/missing.png')).toBeNull();
    blobs.get = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
    expect(await projects.readBlob(projectId, 'refs/a.png')).toBeNull();
  });
});

describe('listProjects', () => {
  it('projects R7 skips a stored project that cannot be read and lists the others newest first', async () => {
    const { context, projectId, advance, database } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    advance(60);
    const later = await projects.createProject(sampleNewProject({ name: 'Later' }));
    if (!later.ok) throw new Error('create failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { id: 'broken', schemaVersion: 99, updatedAt: '2030-01-01T00:00:00.000Z' } as never));
    const listed = await projects.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual([later.value.id, projectId]);
  });
});

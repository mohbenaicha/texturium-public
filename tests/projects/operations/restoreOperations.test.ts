import { describe, expect, it } from 'vitest';
import { createProjectOperations } from '../../../src/projects/operations/projectOperations';
import { createRestoreOperations } from '../../../src/projects/operations/restoreOperations';
import { createSetOperations } from '../../../src/projects/operations/setOperations';
import type { RestoreParts } from '../../../src/projects/ProjectStore';
import { brushTile, neutralTile, sampleNewSet } from '../store/storeFixtures';
import { createOperationsTestWithProject } from './operationsFixtures';

// A project and two sets as an import hands them over: records under ids that no stored project or set has.
async function importParts() {
  const test = await createOperationsTestWithProject();
  const sets = createSetOperations(test.context);
  await sets.saveSet(test.projectId, sampleNewSet('stored-1'));
  await sets.saveSet(test.projectId, sampleNewSet('stored-2'));
  const project = await createProjectOperations(test.context).loadProject(test.projectId);
  const first = await sets.loadSet('stored-1');
  const second = await sets.loadSet('stored-2');
  if (!project.ok || !first.ok || !second.ok) throw new Error('load failed');
  const parts: RestoreParts = {
    project: { ...project.value, id: 'imported', setIds: ['imp-1', 'imp-2'] },
    sets: [
      { ...first.value, id: 'imp-1', projectId: 'imported' },
      { ...second.value, id: 'imp-2', projectId: 'imported' },
    ],
    tiles: [
      { setId: 'imp-1', ...brushTile(0, 1, 2, 0x3800) },
      { setId: 'imp-2', ...brushTile(4, 0, 0, 0x3400) },
    ],
  };
  return { ...test, parts, restore: createRestoreOperations(test.context), sets, projects: createProjectOperations(test.context) };
}

describe('createRestoreOperations', () => {
  it('projects R2 stores the project, every set and every tile, and returns the stored project record', async () => {
    const { restore, parts, sets, projects } = await importParts();
    const restored = await restore.restoreProject(parts);
    expect(restored.ok && restored.value.id).toBe('imported');
    expect(restored.ok && restored.value.setIds).toEqual(['imp-1', 'imp-2']);
    expect((await projects.loadProject('imported')).ok).toBe(true);
    for (const id of ['imp-1', 'imp-2']) expect((await sets.loadSet(id)).ok, id).toBe(true);
    const tiles = await sets.loadBrushTiles('imp-2');
    expect(tiles.ok && tiles.value.map((tile) => tile.layerIndex)).toEqual([4]);
  });

  it('projects R2 the project is stamped with the import time, has no thumbnail marker, and the active set is kept', async () => {
    const { restore, parts, advance, projects } = await importParts();
    advance(600);
    const restored = await restore.restoreProject({ ...parts, project: { ...parts.project, thumbnailKey: 'thumbnail.jpg', activeSetId: 'imp-2' } });
    expect(restored.ok && restored.value.thumbnailKey).toBeUndefined();
    const loaded = await projects.loadProject('imported');
    expect(loaded.ok && [loaded.value.updatedAt, loaded.value.activeSetId, loaded.value.thumbnailKey]).toEqual(['2026-10-18T10:10:00.000Z', 'imp-2', undefined]);
    expect(loaded.ok && loaded.value.createdAt).toBe(parts.project.createdAt);
  });

  it('projects R2 neutral tiles are skipped and the others are stored value for value', async () => {
    const { restore, parts, sets } = await importParts();
    const halfFloats = Uint16Array.from({ length: 4096 }, (_, index) => (index * 3 + 1) % 65000);
    await restore.restoreProject({
      ...parts,
      tiles: [{ setId: 'imp-1', ...neutralTile(0, 0, 0) }, { setId: 'imp-1', layerIndex: 2, tx: 3, ty: 4, size: 64, halfFloats }],
    });
    const tiles = await sets.loadBrushTiles('imp-1');
    expect(tiles.ok && tiles.value).toHaveLength(1);
    expect(tiles.ok && Array.from(tiles.value[0]!.halfFloats)).toEqual(Array.from(halfFloats));
  });

  it('projects R2 a set listed twice, or listed in the project but missing, or present but not listed is refused', async () => {
    const { restore, parts, projects } = await importParts();
    const twice = await restore.restoreProject({ ...parts, project: { ...parts.project, setIds: ['imp-1', 'imp-1'] }, sets: [parts.sets[0]!, { ...parts.sets[0]! }], tiles: [] });
    const missing = await restore.restoreProject({ ...parts, project: { ...parts.project, setIds: ['imp-1', 'imp-2', 'imp-3'] } });
    const unlisted = await restore.restoreProject({ ...parts, project: { ...parts.project, setIds: ['imp-1'] } });
    for (const result of [twice, missing, unlisted]) expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await projects.loadProject('imported')).ok).toBe(false);
  });

  it('projects R2 the same sets in a different order than the project lists them are accepted', async () => {
    const { restore, parts } = await importParts();
    const restored = await restore.restoreProject({ ...parts, sets: [parts.sets[1]!, parts.sets[0]!] });
    expect(restored.ok).toBe(true);
  });

  it('projects R2 an id already used by a stored project or by a stored set is refused and nothing from the import stays', async () => {
    const { restore, parts, projectId, sets } = await importParts();
    const taken = await restore.restoreProject({ ...parts, project: { ...parts.project, id: projectId }, sets: parts.sets.map((set) => ({ ...set, projectId })) });
    expect(taken).toMatchObject({ ok: false, error: { code: 'corrupt', message: 'A project with that id already exists.' } });
    const setTaken = await restore.restoreProject({ ...parts, sets: [{ ...parts.sets[0]!, id: 'stored-1' }, parts.sets[1]!], project: { ...parts.project, setIds: ['stored-1', 'imp-2'] }, tiles: [] });
    expect(setTaken).toMatchObject({ ok: false, error: { code: 'corrupt', message: 'A projection set with that id already exists.' } });
    expect((await sets.loadSet('imp-2')).ok).toBe(false);
    const kept = await sets.loadSet('stored-1');
    expect(kept.ok && kept.value.projectId).toBe(projectId);
  });

  it('projects R2 a set that names another project, or whose id could reach another set\'s files, is refused', async () => {
    const { restore, parts } = await importParts();
    const otherProject = await restore.restoreProject({ ...parts, sets: [{ ...parts.sets[0]!, projectId: 'other' }, parts.sets[1]!] });
    expect(otherProject).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    for (const id of ['a/b', '..', 'a b']) {
      const result = await restore.restoreProject({ ...parts, project: { ...parts.project, setIds: [id, 'imp-2'] }, sets: [{ ...parts.sets[0]!, id }, parts.sets[1]!], tiles: [] });
      expect(result, id).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    }
  });

  it('projects R2 a tile of a set that is not in the project, or a tile in the wrong shape, refuses the whole import', async () => {
    const { restore, parts, projects, sets } = await importParts();
    const stray = await restore.restoreProject({ ...parts, tiles: [{ setId: 'stored-1', ...brushTile(0, 0, 0, 5) }] });
    const wrongLayer = await restore.restoreProject({ ...parts, tiles: [{ setId: 'imp-1', ...brushTile(6, 0, 0, 5) }] });
    const wrongSize = await restore.restoreProject({ ...parts, tiles: [{ setId: 'imp-1', ...brushTile(0, 0, 0, 5), halfFloats: new Uint16Array(16) }] });
    for (const result of [stray, wrongLayer, wrongSize]) expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await projects.loadProject('imported')).ok).toBe(false);
    expect(await sets.loadBrushTiles('imp-1')).toEqual({ ok: true, value: [] });
  });

  it('projects R2 a project or set record that is damaged is corrupt and one from a newer app is schema-too-new', async () => {
    const { restore, parts } = await importParts();
    expect(await restore.restoreProject({ ...parts, project: { ...parts.project, name: '' } })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await restore.restoreProject({ ...parts, project: { ...parts.project, schemaVersion: 99 } })).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
    expect(await restore.restoreProject({ ...parts, sets: [{ ...parts.sets[0]!, schemaVersion: 99 }, parts.sets[1]!] })).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
  });
});

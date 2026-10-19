import { describe, expect, it } from 'vitest';
import type { RestoreParts } from '../../../src/projects/ProjectStore';
import { brushTile, createTestStore, neutralTile, sampleNewProject, sampleNewSet } from './storeFixtures';

// A project and one set as a zip import would hand them over: records under ids no stored project has.
async function partsFromStoredProject() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  await test.store.saveSet('id-1', sampleNewSet('set-1'));
  const project = await test.store.loadProject('id-1');
  const set = await test.store.loadSet('set-1');
  if (!project.ok || !set.ok) throw new Error('load failed');
  const parts: RestoreParts = { project: { ...project.value, id: 'imported', setIds: ['set-1'] }, sets: [{ ...set.value, projectId: 'imported', id: 'imp-set' }], tiles: [{ setId: 'imp-set', ...brushTile(0, 1, 2, 0x3800) }] };
  parts.project.setIds = ['imp-set'];
  return { ...test, parts };
}

describe('restoreProject', () => {
  it('R2 it stores the project, its sets and their tiles in one go, with the import time as the last change and no thumbnail marker', async () => {
    const { store, advance, parts } = await partsFromStoredProject();
    advance(60);
    const restored = await store.restoreProject({ ...parts, project: { ...parts.project, thumbnailKey: 'thumbnail.jpg' } });
    expect(restored.ok).toBe(true);
    const project = await store.loadProject('imported');
    expect(project.ok && project.value.thumbnailKey).toBeUndefined();
    expect(project.ok && project.value.updatedAt).toBe('2026-10-18T10:01:00.000Z');
    expect(project.ok && project.value.setIds).toEqual(['imp-set']);
    expect((await store.loadSet('imp-set')).ok).toBe(true);
    const tiles = await store.loadBrushTiles('imp-set');
    expect(tiles.ok && tiles.value).toHaveLength(1);
  });

  it('R2 a neutral tile is not stored', async () => {
    const { store, parts } = await partsFromStoredProject();
    await store.restoreProject({ ...parts, tiles: [{ setId: 'imp-set', ...neutralTile(0, 0, 0) }, { setId: 'imp-set', ...brushTile(1, 0, 0, 0x3800) }] });
    const tiles = await store.loadBrushTiles('imp-set');
    expect(tiles.ok && tiles.value.map((tile) => tile.layerIndex)).toEqual([1]);
  });

  it('R2 an id already in use is refused and nothing is written', async () => {
    const { store, parts } = await partsFromStoredProject();
    const taken = await store.restoreProject({ ...parts, project: { ...parts.project, id: 'id-1' }, sets: [{ ...parts.sets[0]!, projectId: 'id-1' }] });
    expect(taken).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await store.loadSet('imp-set')).ok).toBe(false);
    const setTaken = await store.restoreProject({ ...parts, sets: [{ ...parts.sets[0]!, id: 'set-1' }], project: { ...parts.project, setIds: ['set-1'] }, tiles: [] });
    expect(setTaken).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await store.loadProject('imported')).ok).toBe(false);
  });

  it('R2 a set that names another project, setIds that do not match the sets, or a set id with a slash is refused', async () => {
    const { store, parts } = await partsFromStoredProject();
    expect(await store.restoreProject({ ...parts, sets: [{ ...parts.sets[0]!, projectId: 'other' }] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await store.restoreProject({ ...parts, project: { ...parts.project, setIds: [] } })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await store.restoreProject({ ...parts, project: { ...parts.project, setIds: ['a/b'] }, sets: [{ ...parts.sets[0]!, id: 'a/b' }], tiles: [] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await store.loadProject('imported')).ok).toBe(false);
  });

  it('R2 a bad tile, or a tile for a set that is not being restored, is refused and nothing is written', async () => {
    const { store, parts } = await partsFromStoredProject();
    const bad = { setId: 'imp-set', layerIndex: 9, tx: 0, ty: 0, size: 64 as const, halfFloats: new Uint16Array(64 * 64) };
    expect(await store.restoreProject({ ...parts, tiles: [bad] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await store.restoreProject({ ...parts, tiles: [{ ...brushTile(0, 0, 0, 0x3800), setId: 'nope' }] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect((await store.loadProject('imported')).ok).toBe(false);
  });

  it('R2 a record with a bad field is refused, and one with a newer schema version is schema-too-new', async () => {
    const { store, parts } = await partsFromStoredProject();
    expect(await store.restoreProject({ ...parts, project: { ...parts.project, name: '' } })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await store.restoreProject({ ...parts, project: { ...parts.project, schemaVersion: 99 } })).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
  });
});

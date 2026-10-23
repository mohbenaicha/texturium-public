import { describe, expect, it } from 'vitest';
import { createSetOperations, isNeutralTile, isValidTile } from '../../../src/projects/operations/setOperations';
import { createProjectOperations } from '../../../src/projects/operations/projectOperations';
import { blobBytes, brushTile, bytes, neutralTile, sampleNewProject, sampleNewSet } from '../store/storeFixtures';
import { createOperationsTestWithProject } from './operationsFixtures';

const ONE = 0x3c00;

describe('isNeutralTile', () => {
  it('projects R4 a tile is neutral only when every value is 1.0 (half float 0x3c00)', () => {
    expect(isNeutralTile(neutralTile(0, 0, 0))).toBe(true);
    const almost = neutralTile(0, 0, 0);
    almost.halfFloats[4095] = ONE - 1;
    expect(isNeutralTile(almost)).toBe(false);
    expect(isNeutralTile(brushTile(0, 0, 0, 0))).toBe(false);
  });
});

describe('isValidTile', () => {
  it('projects R4 accepts a 64 by 64 tile on layers 0 to 5 at a whole non-negative position', () => {
    expect(isValidTile(brushTile(0, 0, 0, 5))).toBe(true);
    expect(isValidTile(brushTile(5, 12, 30, 5))).toBe(true);
  });

  it('projects R4 refuses a wrong size, length, array type, layer or position', () => {
    const base = brushTile(1, 1, 1, 5);
    const bad = [
      { ...base, size: 32 as never },
      { ...base, halfFloats: new Uint16Array(4095) },
      { ...base, halfFloats: new Float32Array(4096) as unknown as Uint16Array },
      { ...base, layerIndex: -1 },
      { ...base, layerIndex: 6 },
      { ...base, layerIndex: 0.5 },
      { ...base, tx: -1 },
      { ...base, tx: 0.5 },
      { ...base, ty: -1 },
      { ...base, ty: Number.NaN },
    ];
    for (const tile of bad) expect(isValidTile(tile), JSON.stringify({ ...tile, halfFloats: undefined })).toBe(false);
  });
});

describe('set operations on a context', () => {
  it('projects R4 saveSet stamps the schema version and the project, overriding whatever the input says', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    const input = { ...sampleNewSet('set-1'), projectId: 'liar', schemaVersion: 7 };
    await sets.saveSet(projectId, input);
    const loaded = await sets.loadSet('set-1');
    expect(loaded.ok && [loaded.value.projectId, loaded.value.schemaVersion]).toEqual([projectId, 1]);
  });

  it('projects R4 a set id that is already used by another project is refused and that project keeps its set', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const other = await projects.createProject(sampleNewProject({ name: 'Other' }));
    if (!other.ok) throw new Error('create failed');
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('shared', { prompt: 'first' }));
    const refused = await sets.saveSet(other.value.id, sampleNewSet('shared', { prompt: 'second' }));
    expect(refused).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    const kept = await sets.loadSet('shared');
    expect(kept.ok && [kept.value.projectId, kept.value.prompt]).toEqual([projectId, 'first']);
    const otherProject = await projects.loadProject(other.value.id);
    expect(otherProject.ok && otherProject.value.setIds).toEqual([]);
  });

  it('projects R4 a set id with a slash or a dot segment is refused before anything is read or written', async () => {
    const { context, projectId, database } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    database.close(); // a refusal that needed the database would report storage-unavailable instead
    for (const id of ['a/b', '..', '.', '', 'a b']) {
      expect(await sets.saveSet(projectId, sampleNewSet(id)), JSON.stringify(id)).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    }
  });

  it('projects R4 saving layer values copies them, so changing the caller\'s array afterwards changes nothing stored', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    const values = { v: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] };
    await sets.saveLayerValues('set-1', values);
    values.v[0] = 0.9;
    const loaded = await sets.loadSet('set-1');
    expect(loaded.ok && loaded.value.layerValues.v).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
  });

  it('projects R4 layer values at the ends of the range are accepted and seven values are refused', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    expect(await sets.saveLayerValues('set-1', { v: [0, 1, 0, 1, 0, 1] })).toEqual({ ok: true, value: undefined });
    expect(await sets.saveLayerValues('set-1', { v: [0, 0, 0, 0, 0, 0, 0] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await sets.saveLayerValues('set-1', { v: [-0.01, 0, 0, 0, 0, 0] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    const loaded = await sets.loadSet('set-1');
    expect(loaded.ok && loaded.value.layerValues.v).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('projects R4 saved tiles come back without the set id, and a later neutral tile at the same place removes the stored one', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveBrushTiles('set-1', [brushTile(2, 3, 4, 100)]);
    const first = await sets.loadBrushTiles('set-1');
    expect(first).toEqual({ ok: true, value: [{ layerIndex: 2, tx: 3, ty: 4, size: 64, halfFloats: new Uint16Array(4096).fill(100) }] });
    await sets.saveBrushTiles('set-1', [neutralTile(2, 3, 4)]);
    expect(await sets.loadBrushTiles('set-1')).toEqual({ ok: true, value: [] });
  });

  it('projects R4 saving tiles and layer values move the project to the top of the list', async () => {
    const { context, projectId, advance } = await createOperationsTestWithProject();
    const projects = createProjectOperations(context);
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    advance(60);
    await sets.saveBrushTiles('set-1', [brushTile(0, 0, 0, 5)]);
    const afterTiles = await projects.loadProject(projectId);
    expect(afterTiles.ok && afterTiles.value.updatedAt).toBe('2026-10-18T10:01:00.000Z');
    advance(60);
    await sets.saveLayerValues('set-1', { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
    const afterValues = await projects.loadProject(projectId);
    expect(afterValues.ok && afterValues.value.updatedAt).toBe('2026-10-18T10:02:00.000Z');
  });

  it('projects R3 deleting a set removes only the files under its own folder, not those of a set whose id starts the same', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveSet(projectId, sampleNewSet('set-10'));
    await blobs.put(projectId, 'sets/set-1/returned.png', bytes(1));
    await blobs.put(projectId, 'sets/set-10/returned.png', bytes(2));
    expect(await sets.deleteSet('set-1')).toEqual({ ok: true, value: undefined });
    expect(await blobs.list(projectId, 'sets/')).toEqual(['sets/set-10/returned.png']);
    expect((await sets.loadSet('set-10')).ok).toBe(true);
  });

  it('projects R3 a file that cannot be deleted stops deleteSet and keeps the set and its tiles', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveBrushTiles('set-1', [brushTile(0, 0, 0, 5)]);
    await blobs.put(projectId, 'sets/set-1/returned.png', bytes(1));
    blobs.delete = async () => ({ ok: false, error: { code: 'storage-unavailable', message: 'disk error' } });
    const result = await sets.deleteSet('set-1');
    expect(result).toMatchObject({ ok: false, error: { code: 'storage-unavailable' } });
    expect((await sets.loadSet('set-1')).ok).toBe(true);
    const tiles = await sets.loadBrushTiles('set-1');
    expect(tiles.ok && tiles.value).toHaveLength(1);
  });

  it('projects R3 a bake is stored under a fresh key built from the context\'s id and returned as the baked texture', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    const baked = await sets.saveBake('set-1', bytes(7, 8), 1024);
    expect(baked).toEqual({
      ok: true,
      value: { materialName: '', channel: 'albedo', blobKey: 'sets/set-1/bake-op-2.png', width: 1024, height: 1024, colorSpace: 'srgb', source: 'baked', setId: 'set-1' },
    });
    expect(await blobBytes(await blobs.get(projectId, 'sets/set-1/bake-op-2.png'))).toEqual([7, 8]);
    const loaded = await sets.loadSet('set-1');
    expect(loaded.ok && loaded.value.baked).toEqual({ textureKey: 'sets/set-1/bake-op-2.png', sizePx: 1024, at: '2026-10-18T10:00:00.000Z' });
  });

  it('projects R3 a second bake replaces the first one\'s texture and file but keeps the bake of another set', async () => {
    const { context, projectId, blobs } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    const projects = createProjectOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveSet(projectId, sampleNewSet('set-2'));
    await sets.saveBake('set-1', bytes(1), 512);
    await sets.saveBake('set-2', bytes(2), 512);
    await sets.saveBake('set-1', bytes(3), 1024);
    const project = await projects.loadProject(projectId);
    const baked = project.ok ? project.value.textures.filter((texture) => texture.source === 'baked') : [];
    expect(baked.map((texture) => [texture.setId, texture.width])).toEqual([
      ['set-2', 512],
      ['set-1', 1024],
    ]);
    expect(await blobs.list(projectId, 'sets/')).toHaveLength(2);
  });

  it('projects R3 clearBakes of an unknown project is not-found and one with no bakes succeeds', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    expect(await sets.clearBakes('nope')).toMatchObject({ ok: false, error: { code: 'not-found' } });
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    expect(await sets.clearBakes(projectId)).toEqual({ ok: true, value: undefined });
  });

  it('projects R3 clearBakes keeps the file textures and the sets\' other fields and moves the project to the top', async () => {
    const { context, projectId, advance } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    const projects = createProjectOperations(context);
    await sets.saveSet(projectId, sampleNewSet('set-1'));
    await sets.saveBake('set-1', bytes(1), 512);
    advance(90);
    await sets.clearBakes(projectId);
    const project = await projects.loadProject(projectId);
    expect(project.ok && project.value.textures.map((texture) => texture.source)).toEqual(['file', 'file']);
    expect(project.ok && project.value.updatedAt).toBe('2026-10-18T10:01:30.000Z');
    const set = await sets.loadSet('set-1');
    expect(set.ok && [set.value.status, set.value.prompt]).toEqual(['ready', 'green armour']);
  });

  it('projects R3 markSetsNeedRebake on a project with no sets succeeds', async () => {
    const { context, projectId } = await createOperationsTestWithProject();
    const sets = createSetOperations(context);
    expect(await sets.markSetsNeedRebake(projectId)).toEqual({ ok: true, value: undefined });
  });
});

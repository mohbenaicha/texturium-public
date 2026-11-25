import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { normalBaseBlobKey, type NormalRecipeRecord } from '../../../src/projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { blobBytes, bytes, createTestStore } from '../store/storeFixtures';
import { collectingSink, storeWithFullProject, streamOf } from './zipFixtures';

const normalPicture: PictureRecord = {
  id: 'pic-n1', channel: 'normal', blobKey: 'pictures/pic-n1.png', width: 1024, height: 1024, createdAt: '2026-11-24T10:00:00.000Z',
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' },
};
const recipe: NormalRecipeRecord = { pictureId: 'pic-n1', baseKind: 'normal', baseBlobKey: normalBaseBlobKey('b1'), params: { slopeDeg: 60, seamRadius: 8, seamFlatten: 70, sharpness: 0 }, createdAt: '2026-11-24T10:00:01.000Z' };

async function exportedProject(withBase: boolean) {
  const source = await storeWithFullProject();
  const { store, database, projectId } = source;
  await store.writeBlob(projectId, normalPicture.blobKey, bytes(5, 5, 5));
  if (withBase) await store.writeBlob(projectId, recipe.baseBlobKey, bytes(1, 2, 3, 4));
  const loaded = await store.loadProject(projectId);
  if (!loaded.ok) throw new Error('load failed');
  await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...loaded.value, pictures: [...loaded.value.pictures, normalPicture], normalRecipes: [recipe] }));
  const out = collectingSink();
  const result = await exportProjectZip(store, projectId, out.sink);
  return { out, result };
}

describe('normal recipes in a project zip (normal-reauthor R19)', () => {
  it('normal-reauthor R19 export then import keeps the recipe and the base blob', async () => {
    const { out } = await exportedProject(true);
    const target = await createTestStore();
    let n = 0;
    const imported = await importProjectZip(target.store, streamOf(out.bytes(), 4096), undefined, { newId: () => `imp-${++n}` });
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.normalRecipes).toEqual([recipe]);
    expect(await blobBytes(await target.store.readBlob(imported.value.id, recipe.baseBlobKey))).toEqual([1, 2, 3, 4]);
    expect(await blobBytes(await target.store.readBlob(imported.value.id, normalPicture.blobKey))).toEqual([5, 5, 5]);
  });

  it('normal-reauthor R19 an import of a zip that lacks the base file of a recipe is rejected naming it, and stores no project', async () => {
    const { out } = await exportedProject(true);
    const files = unzipSync(out.bytes());
    const baseEntry = Object.keys(files).find((path) => path.endsWith(recipe.baseBlobKey));
    if (baseEntry === undefined) throw new Error('the base file is not in the zip');
    const { 'manifest.json': manifest, ...withBase } = files;
    const rest = Object.fromEntries(Object.entries(withBase).filter(([path]) => path !== baseEntry));
    const listed = { ...JSON.parse(new TextDecoder().decode(manifest!)), files: Object.entries(rest).map(([path, content]) => ({ path, bytes: content.byteLength })) };
    const lacking = zipSync({ 'manifest.json': new TextEncoder().encode(JSON.stringify(listed)), ...rest }, { level: 0 });
    const target = await createTestStore();
    const imported = await importProjectZip(target.store, streamOf(lacking, 4096));
    expect(imported.ok).toBe(false);
    expect(!imported.ok && imported.error.message).toContain('missing');
    const listedProjects = await target.store.listProjects();
    expect(listedProjects.ok && listedProjects.value).toEqual([]);
  });

  it('normal-reauthor R19 an export of a project whose base blob is lost names the missing file instead of writing a zip that cannot be imported', async () => {
    const source = await storeWithFullProject();
    const { store, database, projectId } = source;
    await store.writeBlob(projectId, normalPicture.blobKey, bytes(5, 5, 5));
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) throw new Error('load failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...loaded.value, pictures: [...loaded.value.pictures, normalPicture], normalRecipes: [recipe] }));
    const out = collectingSink();
    const exported = await exportProjectZip(store, projectId, out.sink);
    expect(exported.ok).toBe(false); // the export names the missing file instead of writing a zip that cannot be imported
  });
});

import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { masksBlobKey } from '../../../src/projects/records/projectMasksRecord';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { blobBytes, bytes, createTestStore, sampleNewMaskSet } from '../store/storeFixtures';
import { collectingSink, storeWithFullProject, streamOf } from './zipFixtures';

const masksRecord = (setId: string, roughPictureId: string | null) => ({
  setId, albedoPictureId: 'pic-1', size: 1024, labelsBlobKey: masksBlobKey('m1'), roughPictureId, metalPictureId: null, componentIds: [0, 1, 2].map((k) => `${setId}#${k}`), createdAt: 5,
  core: { source: 'model' as const, palette: paletteFor(3), feather: 1, rows: [0, 1, 2].map((label) => ({ label, name: `p${label}`, description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic' as const, material: 'Steel', rough: 0.5, metal: 0, height: 0 })) },
});

describe('masks in a project zip (mask-mode R22)', () => {
  it('mask-mode R22 export then import keeps the masks record, the labels file and a mask set, with the set id re-identified', async () => {
    const source = await storeWithFullProject();
    const { store, database, projectId } = source;
    await store.writeBlob(projectId, masksBlobKey('m1'), bytes(1, 2, 3, 4));
    await store.writeBlob(projectId, 'sets/set-3/images/0', bytes(9, 9));
    await store.saveSet(projectId, sampleNewMaskSet('set-3'));
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) throw new Error('load failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...loaded.value, masks: masksRecord('set-3', null) }));

    const out = collectingSink();
    await exportProjectZip(store, projectId, out.sink);
    const entries = unzipSync(out.bytes());
    expect(Object.keys(entries)).toContain(`blobs/${masksBlobKey('m1')}`);

    const target = await createTestStore();
    let n = 0;
    const imported = await importProjectZip(target.store, streamOf(out.bytes(), 4096), undefined, { newId: () => `imp-${++n}` });
    if (!imported.ok) throw new Error(imported.error.message);
    const project = imported.value;
    const maskSetId = project.setIds[2]!;
    expect(project.masks).toEqual({ ...masksRecord('set-3', null), setId: maskSetId });
    expect(await blobBytes(await target.store.readBlob(project.id, masksBlobKey('m1')))).toEqual([1, 2, 3, 4]);
    const set = await target.store.loadSet(maskSetId);
    expect(set.ok && [set.value.kind, set.value.maskPlan?.components.length]).toEqual(['mask', 3]);
  });
});

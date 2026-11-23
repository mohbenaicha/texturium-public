import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { masksBlobKey } from '../../../src/projects/records/projectMasksRecord';
import { bytes, createTestStore, sampleNewMaskSet, sampleNewProject, sampleNewSet } from './storeFixtures';

const MATCHES = [0, 1, 2].map((k) => ({ material: `mat ${k}`, top3: ['a', 'b', 'c'], kind: 'embedding' as const }));
const NEW_VALUES = { v: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4] };

const namedMasks = (labelsBlobKey: string) => ({
  setId: 'set-1', albedoPictureId: 'pic-1', size: 1024, labelsBlobKey, roughPictureId: null, metalPictureId: null, createdAt: 1, componentIds: ['a', 'b'],
  core: { source: 'model' as const, palette: paletteFor(2), feather: 1, rows: [0, 1].map((label) => ({ label, name: 'n', description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic' as const, material: 'Steel', rough: 0.5, metal: 0, height: 0 })) },
});

async function storeWithMaskSet() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  await test.store.saveSet('id-1', sampleNewMaskSet('set-1'));
  return test;
}

describe('saveMaskMatches (mask-mode R21)', () => {
  it('mask-mode R21 stores the matches in the plan and changes nothing else', async () => {
    const { store } = await storeWithMaskSet();
    const before = await store.loadSet('set-1');
    expect(await store.saveMaskMatches('set-1', MATCHES)).toEqual({ ok: true, value: undefined });
    const after = await store.loadSet('set-1');
    if (!before.ok || !after.ok) throw new Error('load failed');
    expect(after.value.maskPlan?.matches).toEqual(MATCHES);
    expect({ ...after.value, maskPlan: { ...after.value.maskPlan!, matches: undefined } }).toEqual({ ...before.value, maskPlan: { ...before.value.maskPlan!, matches: undefined } });
  });

  it('mask-mode R21 a saveLayerValues running at the same time keeps both writes, in either order', async () => {
    for (const order of ['matches-first', 'values-first']) {
      const { store } = await storeWithMaskSet();
      const writes = order === 'matches-first' ? [store.saveMaskMatches('set-1', MATCHES), store.saveLayerValues('set-1', NEW_VALUES)] : [store.saveLayerValues('set-1', NEW_VALUES), store.saveMaskMatches('set-1', MATCHES)];
      await Promise.all(writes);
      const loaded = await store.loadSet('set-1');
      expect(loaded.ok && [loaded.value.maskPlan?.matches, loaded.value.layerValues]).toEqual([MATCHES, NEW_VALUES]);
    }
  });

  it('mask-mode R21 matches of another length are refused and nothing is stored', async () => {
    const { store } = await storeWithMaskSet();
    const result = await store.saveMaskMatches('set-1', MATCHES.slice(0, 2));
    expect(!result.ok && result.error.code).toBe('corrupt');
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value.maskPlan?.matches).toBeUndefined();
  });

  it('mask-mode R21 an albedo set has no plan, so it is refused', async () => {
    const { store } = await storeWithMaskSet();
    await store.saveSet('id-1', sampleNewSet('set-2'));
    const result = await store.saveMaskMatches('set-2', MATCHES);
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('mask-mode R21 an unknown set is not-found', async () => {
    const { store } = await storeWithMaskSet();
    const result = await store.saveMaskMatches('nope', MATCHES);
    expect(!result.ok && result.error.code).toBe('not-found');
  });
});

describe('the orphan sweep also covers masks files (mask-mode R22)', () => {
  it('mask-mode R22 removes a masks/ file no record names and keeps the one the project names', async () => {
    const { store, blobs, database } = await storeWithMaskSet();
    await blobs.put('id-1', masksBlobKey('stray'), bytes(1));
    await blobs.put('id-1', masksBlobKey('kept'), bytes(2));
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...loaded.value, masks: namedMasks(masksBlobKey('kept')) }));
    const swept = await store.sweepOrphanPictures('id-1');
    expect(swept.ok && swept.value.deleted).toBe(1);
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('kept')]);
  });
});

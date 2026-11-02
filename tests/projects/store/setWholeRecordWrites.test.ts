import { describe, expect, it } from 'vitest';
import { brushTile, bytes, createTestStore, sampleNewProject, sampleNewSet, sampleStoredV1Set, sampleTwoImageSet, type TestStore } from './storeFixtures';

// Custom R26 and data-model: every write of a set (layer values, bake status, rebake mark) writes the whole version 2 record, never version 1
// fields into a version 2 one; brush tiles are stored apart and never for a layer that has no image (R22).

async function storeWithProject(): Promise<TestStore> {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return test;
}

const storedRaw = async ({ database }: TestStore, setId: string): Promise<Record<string, unknown>> => {
  const found = await database.run(['sets'], 'readonly', (tx) => tx.get('sets', setId));
  if (!found.ok || found.value === undefined) throw new Error('no stored set');
  return found.value as unknown as Record<string, unknown>;
};

async function withV1Set(): Promise<TestStore> {
  const test = await storeWithProject();
  await test.database.run(['projects', 'sets'], 'readwrite', async (tx) => {
    await tx.put('sets', sampleStoredV1Set('set-1', 'id-1') as never);
    const project = await tx.get('projects', 'id-1');
    await tx.put('projects', { ...project!, setIds: ['set-1'] });
  });
  return test;
}

const twoImageSet = () => sampleTwoImageSet('set-1');

const NEW_VALUES = { v: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4] };

function expectWholeVersion2(raw: Record<string, unknown>): void {
  expect(raw['schemaVersion']).toBe(2);
  expect(raw).not.toHaveProperty('atlas');
  expect(raw).not.toHaveProperty('returnedImage');
  expect(Array.isArray(raw['atlases'])).toBe(true);
  expect(Array.isArray(raw['images'])).toBe(true);
  expect(Array.isArray(raw['sheetRequests'])).toBe(true);
  for (const camera of raw['cameras'] as Record<string, unknown>[]) expect(camera).toHaveProperty('imageIndex');
}

describe('writes of a version 1 set (custom R26)', () => {
  it('custom R26 a layer value write stores the whole version 2 record: one image that keeps returned.png, every camera on image 0, no version 1 fields', async () => {
    const test = await withV1Set();
    expect(await test.store.saveLayerValues('set-1', NEW_VALUES)).toEqual({ ok: true, value: undefined });
    const raw = await storedRaw(test, 'set-1');
    expectWholeVersion2(raw);
    expect(raw['layerValues']).toEqual(NEW_VALUES);
    expect((raw['images'] as { blobKey: string }[]).map((image) => image.blobKey)).toEqual(['sets/set-1/returned.png']);
    expect((raw['cameras'] as { imageIndex: number }[]).map((camera) => camera.imageIndex)).toEqual([0, 0, 0, 0, 0, 0]);
    const loaded = await test.store.loadSet('set-1');
    expect(loaded.ok && [loaded.value.schemaVersion, loaded.value.images.length, loaded.value.layerValues]).toEqual([2, 1, NEW_VALUES]);
  });

  it('custom R26 a bake stores the whole version 2 record with the bake and the ready status', async () => {
    const test = await withV1Set();
    const baked = await test.store.saveBake('set-1', bytes(7), 1024);
    expect(baked.ok).toBe(true);
    const raw = await storedRaw(test, 'set-1');
    expectWholeVersion2(raw);
    expect(raw['status']).toBe('ready');
    expect(raw['baked']).toMatchObject({ sizePx: 1024 });
  });

  it('custom R26 the rebake mark stores the whole version 2 record', async () => {
    const test = await withV1Set();
    expect(await test.store.markSetsNeedRebake('id-1')).toEqual({ ok: true, value: undefined });
    const raw = await storedRaw(test, 'set-1');
    expectWholeVersion2(raw);
    expect(raw['status']).toBe('needs-rebake');
  });

  it('custom R26 after a paint and a reload the set reads as a whole one-image version 2 set with its tiles', async () => {
    const test = await withV1Set();
    expect(await test.store.saveBrushTiles('set-1', [brushTile(0, 1, 2, 0x3000)])).toEqual({ ok: true, value: undefined });
    expect(await test.store.saveLayerValues('set-1', NEW_VALUES)).toEqual({ ok: true, value: undefined });
    expectWholeVersion2(await storedRaw(test, 'set-1'));
    const loaded = await test.store.loadSet('set-1');
    expect(loaded.ok && [loaded.value.schemaVersion, loaded.value.images.map((image) => image.blobKey), loaded.value.atlases[0]!.canvas]).toEqual([2, ['sets/set-1/returned.png'], { width: 2048, height: 2048 }]);
    const tiles = await test.store.loadBrushTiles('set-1');
    expect(tiles.ok && tiles.value.map((tile) => [tile.layerIndex, tile.tx, tile.ty])).toEqual([[0, 1, 2]]);
  });

  it('custom R26 a write to a set that cannot be read is refused as corrupt and changes nothing', async () => {
    const test = await withV1Set();
    const broken = { ...sampleStoredV1Set('set-1', 'id-1'), atlas: 'big' };
    await test.database.run(['sets'], 'readwrite', (tx) => tx.put('sets', broken as never));
    const refused = await test.store.saveLayerValues('set-1', NEW_VALUES);
    expect(!refused.ok && refused.error.code).toBe('corrupt');
    expect(await storedRaw(test, 'set-1')).toEqual(broken);
  });

  it('custom R26 a set that cannot be read does not stop the rebake mark of the other sets', async () => {
    const test = await withV1Set();
    await test.store.saveSet('id-1', sampleNewSet('set-2'));
    await test.database.run(['sets'], 'readwrite', (tx) => tx.put('sets', { ...sampleStoredV1Set('set-1', 'id-1'), atlas: 'big' } as never));
    expect(await test.store.markSetsNeedRebake('id-1')).toEqual({ ok: true, value: undefined });
    const other = await test.store.loadSet('set-2');
    expect(other.ok && other.value.status).toBe('needs-rebake');
  });
});

describe('writes of a version 2 set (custom R26)', () => {
  async function withTwoImageSet(): Promise<TestStore> {
    const test = await storeWithProject();
    expect(await test.store.saveSet('id-1', twoImageSet())).toEqual({ ok: true, value: undefined });
    return test;
  }

  it('custom R26 a layer value write keeps every image, atlas, sheet request and camera image', async () => {
    const test = await withTwoImageSet();
    await test.store.saveLayerValues('set-1', NEW_VALUES);
    const loaded = await test.store.loadSet('set-1');
    expect(loaded).toEqual({ ok: true, value: { ...twoImageSet(), schemaVersion: 2, projectId: 'id-1', layerValues: NEW_VALUES } });
    expectWholeVersion2(await storedRaw(test, 'set-1'));
  });

  it('custom R26 a bake and then the rebake mark keep every image, atlas, sheet request and camera image', async () => {
    const test = await withTwoImageSet();
    await test.store.saveBake('set-1', bytes(7), 512);
    await test.store.markSetsNeedRebake('id-1');
    const loaded = await test.store.loadSet('set-1');
    expect(loaded.ok && { ...loaded.value, status: 'x', baked: undefined }).toEqual({ ...twoImageSet(), schemaVersion: 2, projectId: 'id-1', status: 'x', baked: undefined });
    expect(loaded.ok && [loaded.value.status, loaded.value.baked?.sizePx]).toEqual(['needs-rebake', 512]);
    expectWholeVersion2(await storedRaw(test, 'set-1'));
  });

  it('custom R26 a paint leaves the stored record exactly as it was', async () => {
    const test = await withTwoImageSet();
    const before = await storedRaw(test, 'set-1');
    await test.store.saveBrushTiles('set-1', [brushTile(3, 0, 0, 0x3000)]);
    expect(await storedRaw(test, 'set-1')).toEqual(before);
  });

  it('custom R22 brush tiles of a layer that has no image are refused and none of the call is stored', async () => {
    const test = await withTwoImageSet();
    const refused = await test.store.saveBrushTiles('set-1', [brushTile(0, 0, 0, 0x3000), brushTile(5, 0, 0, 0x3000)]);
    expect(!refused.ok && refused.error.code).toBe('corrupt');
    const tiles = await test.store.loadBrushTiles('set-1');
    expect(tiles.ok && tiles.value).toEqual([]);
    expect(await test.store.saveBrushTiles('set-1', [brushTile(4, 0, 0, 0x3000)])).toEqual({ ok: true, value: undefined });
  });
});

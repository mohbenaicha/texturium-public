import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openProjectsDatabase, type ProjectsDatabase, type StoredBrushTile } from '../../../src/projects/storage/indexedDbRecords';
import { StoreAbort } from '../../../src/projects/storeError';
import { sampleProjectRecord } from '../projectFixtures';

async function openFresh(factory: IDBFactory = new IDBFactory()): Promise<{ database: ProjectsDatabase; factory: IDBFactory }> {
  const opened = await openProjectsDatabase(factory);
  if (!opened.ok) throw new Error(opened.error.message);
  return { database: opened.value, factory };
}

const tileOf = (setId: string, layerIndex: number, tx: number, ty: number, fill = 1): StoredBrushTile => ({
  setId,
  layerIndex,
  tx,
  ty,
  size: 64,
  halfFloats: new Uint16Array(64 * 64).fill(fill),
});

function describeRawDatabase(factory: IDBFactory): Promise<{ version: number; stores: Record<string, { keyPath: unknown; indexes: string[] }> }> {
  return new Promise((resolve, reject) => {
    const request = factory.open('projects');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const stores: Record<string, { keyPath: unknown; indexes: string[] }> = {};
      const tx = db.transaction([...db.objectStoreNames], 'readonly');
      for (const name of db.objectStoreNames) {
        const store = tx.objectStore(name);
        stores[name] = { keyPath: store.keyPath, indexes: [...store.indexNames] };
      }
      const version = db.version;
      db.close();
      resolve({ version, stores });
    };
  });
}

describe('projects database: layout', () => {
  it('R1 a new database is version 1 with the five stores and the two list indexes', async () => {
    const { database, factory } = await openFresh();
    database.close();
    const raw = await describeRawDatabase(factory);
    expect(raw.version).toBe(1);
    expect(Object.keys(raw.stores).sort()).toEqual(['brushTiles', 'projects', 'sets', 'settings', 'thumbnails']);
    expect(raw.stores['projects']).toEqual({ keyPath: 'id', indexes: ['updatedAt'] });
    expect(raw.stores['sets']).toEqual({ keyPath: 'id', indexes: ['projectId'] });
    expect(raw.stores['brushTiles']?.keyPath).toEqual(['setId', 'layerIndex', 'tx', 'ty']);
  });

  it('R1 data survives closing and opening the database again', async () => {
    const first = await openFresh();
    await first.database.run(['projects'], 'readwrite', (tx) => tx.put('projects', sampleProjectRecord({ id: 'p1' })));
    first.database.close();
    const second = await openFresh(first.factory);
    const read = await second.database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'p1'));
    expect(read).toEqual({ ok: true, value: sampleProjectRecord({ id: 'p1' }) });
  });
});

describe('projects database: typed records', () => {
  it('R3 a project record is stored and read back equal, and removing it leaves nothing', async () => {
    const { database } = await openFresh();
    const record = sampleProjectRecord({ id: 'p1', name: 'Boots' });
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', record));
    const found = await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'p1'));
    expect(found).toEqual({ ok: true, value: record });
    await database.run(['projects'], 'readwrite', (tx) => tx.remove('projects', 'p1'));
    const gone = await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'p1'));
    expect(gone).toEqual({ ok: true, value: undefined });
  });

  it('R3 projects are listed newest change first', async () => {
    const { database } = await openFresh();
    await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'old', updatedAt: '2026-01-01T00:00:00.000Z' }));
      await tx.put('projects', sampleProjectRecord({ id: 'new', updatedAt: '2026-03-01T00:00:00.000Z' }));
      await tx.put('projects', sampleProjectRecord({ id: 'mid', updatedAt: '2026-02-01T00:00:00.000Z' }));
    });
    const listed = await database.run(['projects'], 'readonly', (tx) => tx.listProjectsNewestFirst());
    expect(listed.ok && listed.value.map((record) => record.id)).toEqual(['new', 'mid', 'old']);
  });

  it('R3 the sets of one project are found by project id and other projects\' sets are not', async () => {
    const { database } = await openFresh();
    await database.run(['sets'], 'readwrite', async (tx) => {
      await tx.put('sets', { id: 's1', projectId: 'p1' });
      await tx.put('sets', { id: 's2', projectId: 'p2' });
      await tx.put('sets', { id: 's3', projectId: 'p1' });
    });
    const found = await database.run(['sets'], 'readonly', (tx) => tx.listSetsOfProject('p1'));
    expect(found.ok && found.value.map((set) => set.id).sort()).toEqual(['s1', 's3']);
  });

  it('R3 brush tiles round-trip with their half floats; a set\'s tiles are listed and removed without touching other sets', async () => {
    const { database } = await openFresh();
    await database.run(['brushTiles'], 'readwrite', async (tx) => {
      await tx.put('brushTiles', tileOf('a', 0, 1, 2, 7));
      await tx.put('brushTiles', tileOf('a', 3, 0, 0, 8));
      await tx.put('brushTiles', tileOf('b', 0, 1, 2, 9));
    });
    const tilesOfA = await database.run(['brushTiles'], 'readonly', (tx) => tx.listTilesOfSet('a'));
    expect(tilesOfA.ok && tilesOfA.value.length).toBe(2);
    if (tilesOfA.ok) {
      const first = tilesOfA.value.find((tile) => tile.layerIndex === 0);
      expect(first?.halfFloats).toBeInstanceOf(Uint16Array);
      expect(first?.halfFloats.length).toBe(4096);
      expect(first?.halfFloats[100]).toBe(7);
    }
    await database.run(['brushTiles'], 'readwrite', (tx) => tx.removeTilesOfSet('a'));
    const afterA = await database.run(['brushTiles'], 'readonly', (tx) => tx.listTilesOfSet('a'));
    const afterB = await database.run(['brushTiles'], 'readonly', (tx) => tx.listTilesOfSet('b'));
    expect(afterA.ok && afterA.value).toEqual([]);
    expect(afterB.ok && afterB.value.length).toBe(1);
  });

  it('R3 writing a tile at the same set, layer and position replaces it', async () => {
    const { database } = await openFresh();
    await database.run(['brushTiles'], 'readwrite', (tx) => tx.put('brushTiles', tileOf('a', 1, 4, 5, 1)));
    await database.run(['brushTiles'], 'readwrite', (tx) => tx.put('brushTiles', tileOf('a', 1, 4, 5, 2)));
    const tiles = await database.run(['brushTiles'], 'readonly', (tx) => tx.listTilesOfSet('a'));
    expect(tiles.ok && tiles.value.length).toBe(1);
    expect(tiles.ok && tiles.value[0]?.halfFloats[0]).toBe(2);
  });

  it('R3 a thumbnail is kept per project and the app settings under one fixed key', async () => {
    const { database } = await openFresh();
    const jpeg = new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' });
    await database.run(['thumbnails', 'settings'], 'readwrite', async (tx) => {
      await tx.putAt('thumbnails', 'p1', jpeg);
      await tx.putAt('settings', 'app', { lastOpenProjectId: 'p1' });
    });
    const read = await database.run(['thumbnails', 'settings'], 'readonly', async (tx) => ({
      thumbnail: await tx.get('thumbnails', 'p1'),
      other: await tx.get('thumbnails', 'p2'),
      settings: await tx.get('settings', 'app'),
    }));
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.value.thumbnail?.size).toBe(3);
      expect(read.value.other).toBeUndefined();
      expect(read.value.settings).toEqual({ lastOpenProjectId: 'p1' });
    }
  });
});

describe('projects database: transactions and failures', () => {
  it('R1 work across several stores in one run is all kept, so one run can delete a whole project', async () => {
    const { database } = await openFresh();
    await database.run(['projects', 'sets', 'brushTiles', 'thumbnails'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'p1' }));
      await tx.put('sets', { id: 's1', projectId: 'p1' });
      await tx.put('brushTiles', tileOf('s1', 0, 0, 0));
      await tx.putAt('thumbnails', 'p1', new Blob([new Uint8Array([1])]));
    });
    const removed = await database.run(['projects', 'sets', 'brushTiles', 'thumbnails'], 'readwrite', async (tx) => {
      for (const set of await tx.listSetsOfProject('p1')) {
        await tx.removeTilesOfSet(set.id);
        await tx.remove('sets', set.id);
      }
      await tx.remove('thumbnails', 'p1');
      await tx.remove('projects', 'p1');
    });
    expect(removed.ok).toBe(true);
    const left = await database.run(['projects', 'sets', 'brushTiles', 'thumbnails'], 'readonly', async (tx) => [
      await tx.get('projects', 'p1'),
      (await tx.listSetsOfProject('p1')).length,
      (await tx.listTilesOfSet('s1')).length,
      await tx.get('thumbnails', 'p1'),
    ]);
    expect(left).toEqual({ ok: true, value: [undefined, 0, 0, undefined] });
  });

  it('R1 when the work fails part way, none of its writes are kept and the earlier data is untouched', async () => {
    const { database } = await openFresh();
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', sampleProjectRecord({ id: 'p1', name: 'Before' })));
    const failed = await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'p1', name: 'After' }));
      await tx.put('projects', sampleProjectRecord({ id: 'p2' }));
      throw new Error('stop half way');
    });
    expect(failed.ok).toBe(false);
    const read = await database.run(['projects'], 'readonly', async (tx) => [(await tx.get('projects', 'p1'))?.name, await tx.get('projects', 'p2')]);
    expect(read).toEqual({ ok: true, value: ['Before', undefined] });
  });

  it('R1 work that waits on something other than the database lets the browser commit early; stopping afterwards is reported as an interrupted save, not as the work\'s own error', async () => {
    const { database } = await openFresh();
    const failed = await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'p1' }));
      await new Promise((resolve) => setTimeout(resolve, 5)); // the transaction has no pending request, so the browser commits it
      throw new StoreAbort({ code: 'not-found', message: 'gone' });
    });
    expect(!failed.ok && failed.error.code).toBe('storage-unavailable');
    expect(!failed.ok && failed.error.message).toMatch(/part-way/);
  });

  it('R1 a full disk during a write is reported as quota-exceeded and the earlier data stays', async () => {
    const { database } = await openFresh();
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', sampleProjectRecord({ id: 'p1', name: 'Before' })));
    const failed = await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'p1', name: 'After' }));
      throw new DOMException('disk full', 'QuotaExceededError');
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('quota-exceeded');
    const read = await database.run(['projects'], 'readonly', async (tx) => (await tx.get('projects', 'p1'))?.name);
    expect(read).toEqual({ ok: true, value: 'Before' });
  });

  it('R1 work can stop itself with a store error: that error comes back as is and none of its writes are kept', async () => {
    const { database } = await openFresh();
    const stopped = await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', sampleProjectRecord({ id: 'p1' }));
      throw new StoreAbort({ code: 'not-found', message: 'That project is gone.' });
    });
    expect(stopped).toEqual({ ok: false, error: { code: 'not-found', message: 'That project is gone.' } });
    const read = await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'p1'));
    expect(read).toEqual({ ok: true, value: undefined });
  });

  it('R1 a browser without IndexedDB, or one that refuses to open it, reports storage-unavailable', async () => {
    const missing = await openProjectsDatabase(undefined);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('storage-unavailable');
    const refusing = {
      open() {
        throw new DOMException('blocked', 'SecurityError');
      },
    } as unknown as IDBFactory;
    const refused = await openProjectsDatabase(refusing);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe('storage-unavailable');
  });
});

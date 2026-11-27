import { describe, expect, it } from 'vitest';
import { StoreAbort, storeFailure } from '../../src/projects';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';
import type { StoredBrushTile } from '../../src/projects/storage/indexedDbRecords';
import { createDesktopProjectsDatabase } from '../../src/storage-desktop/createDesktopProjectsDatabase';
import { createDesktopRecordEngine } from '../../src/storage-desktop/DesktopRecordEngine';
import { createBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { createMemoryBlobStore } from '../../src/projects/storage/memoryBlobStore';
import { readGolden, runStoredFormatScript, toPlain } from '../projects/store/storedFormatScript';
import { createMemoryRecordBridge } from '../support/storageDesktop/memoryRecordBridge';

const project = (id: string, updatedAt: string): ProjectRecord => ({ id, name: `Project ${id}`, updatedAt }) as unknown as ProjectRecord;
const set = (id: string, projectId: string, extra: Record<string, unknown> = {}) => ({ id, projectId, status: 'ready', ...extra });
const tile = (setId: string, layerIndex: number, tx: number, ty: number, fill = 1): StoredBrushTile => ({ setId, layerIndex, tx, ty, size: 64, halfFloats: new Uint16Array(4096).fill(fill) });
const text = (bytes: Uint8Array | null): string => new TextDecoder().decode(bytes ?? new Uint8Array());

function open() {
  const bridge = createMemoryRecordBridge();
  return { bridge, database: createDesktopProjectsDatabase(createDesktopRecordEngine(bridge)) };
}
const ALL = ['projects', 'sets', 'brushTiles', 'thumbnails', 'settings'] as never;

describe('createDesktopProjectsDatabase projects and settings (storage-backends R5)', () => {
  it('R5 a project is stored as JSON in the projects collection, read back by id, and undefined when missing', async () => {
    const { bridge, database } = open();
    const saved = await database.run(ALL, 'readwrite', (tx) => tx.put('projects', project('p1', '2026-01-01T00:00:00.000Z')));
    expect(saved.ok).toBe(true);
    expect(JSON.parse(text(await bridge.get('projects', 'p1')))).toMatchObject({ id: 'p1', name: 'Project p1' });
    const read = await database.run(ALL, 'readonly', async (tx) => ({ found: await tx.get('projects', 'p1'), missing: await tx.get('projects', 'nope') }));
    expect(read).toEqual({ ok: true, value: { found: project('p1', '2026-01-01T00:00:00.000Z'), missing: undefined } });
  });

  it('R5 projects list newest change first, equal times by id largest first, as the IndexedDB index read backwards does', async () => {
    const { database } = open();
    await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('projects', project('a', '2026-01-01T00:00:00.000Z'));
      await tx.put('projects', project('b', '2026-03-01T00:00:00.000Z'));
      await tx.put('projects', project('c', '2026-03-01T00:00:00.000Z'));
      await tx.put('projects', project('d', '2026-02-01T00:00:00.000Z'));
    });
    const listed = await database.run(ALL, 'readonly', (tx) => tx.listProjectsNewestFirst());
    expect(listed.ok && listed.value.map((record) => record.id)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('R5 a project removed inside a run is gone from get and from the list; thumbnails and settings are separate records', async () => {
    const { database } = open();
    await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('projects', project('a', '2026-01-01T00:00:00.000Z'));
      await tx.putAt('settings', 'app', { theme: 'dark', n: 2 });
    });
    const result = await database.run(ALL, 'readwrite', async (tx) => {
      await tx.remove('projects', 'a');
      return { got: await tx.get('projects', 'a'), list: await tx.listProjectsNewestFirst(), settings: await tx.get('settings', 'app') };
    });
    expect(result).toEqual({ ok: true, value: { got: undefined, list: [], settings: { theme: 'dark', n: 2 } } });
  });

  it('R5 a thumbnail goes in as a Blob and comes out as an image/jpeg Blob with the same bytes', async () => {
    const { bridge, database } = open();
    await database.run(ALL, 'readwrite', (tx) => tx.putAt('thumbnails', 'p1', new Blob([Uint8Array.from([9, 8, 7])], { type: 'image/jpeg' })));
    expect([...(await bridge.get('thumbnails', 'p1'))!]).toEqual([9, 8, 7]);
    const read = await database.run(ALL, 'readonly', (tx) => tx.get('thumbnails', 'p1'));
    expect(read.ok && read.value?.type).toBe('image/jpeg');
    expect(read.ok && [...new Uint8Array(await read.value!.arrayBuffer())]).toEqual([9, 8, 7]);
    const missing = await database.run(ALL, 'readonly', (tx) => tx.get('thumbnails', 'none'));
    expect(missing).toEqual({ ok: true, value: undefined });
  });

  it('R5 a record holding bytes is refused as "corrupt" and nothing of that run is saved', async () => {
    const { bridge, database } = open();
    const result = await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('projects', project('ok', '2026-01-01T00:00:00.000Z'));
      await tx.put('projects', { ...project('bad', '2026-01-02T00:00:00.000Z'), blob: new Uint8Array(2) } as never);
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(await bridge.get('projects', 'ok')).toBeNull();
  });
});

describe('createDesktopProjectsDatabase sets and tiles (storage-backends R5)', () => {
  it('R5 sets are stored under their project, listed by project in id order, and a set put with another project moves', async () => {
    const { bridge, database } = open();
    await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('sets', set('s2', 'p1'));
      await tx.put('sets', set('s1', 'p1', { layerValues: { v: [1, 2] } }));
      await tx.put('sets', set('s3', 'p2'));
    });
    expect((await bridge.list('sets', { by: 'parent', parent: 'p1' })).map((entry) => entry.key)).toEqual(['s1', 's2']);
    const first = await database.run(ALL, 'readonly', async (tx) => ({ p1: await tx.listSetsOfProject('p1'), one: await tx.get('sets', 's1') }));
    expect(first.ok && first.value.p1.map((record) => record.id)).toEqual(['s1', 's2']);
    expect(first.ok && first.value.one).toEqual(set('s1', 'p1', { layerValues: { v: [1, 2] } }));
    await database.run(ALL, 'readwrite', (tx) => tx.put('sets', set('s1', 'p2')));
    const moved = await database.run(ALL, 'readonly', async (tx) => ({ p1: await tx.listSetsOfProject('p1'), p2: await tx.listSetsOfProject('p2') }));
    expect(moved.ok && moved.value.p1.map((record) => record.id)).toEqual(['s2']);
    expect(moved.ok && moved.value.p2.map((record) => record.id)).toEqual(['s1', 's3']);
  });

  it('R5 a tile is 8192 bytes under its set, read back by [set, layer, tx, ty] as the same half floats', async () => {
    const { bridge, database } = open();
    await database.run(ALL, 'readwrite', (tx) => tx.put('brushTiles', tile('s1', 2, 3, 4, 0x3c00)));
    const stored = await bridge.list('brushTiles', { by: 'parent', parent: 's1' });
    expect(stored.map((entry) => [entry.key, entry.value.length])).toEqual([['s1/2/3/4', 8192]]);
    const read = await database.run(ALL, 'readonly', async (tx) => ({ found: await tx.get('brushTiles', ['s1', 2, 3, 4]), missing: await tx.get('brushTiles', ['s1', 9, 9, 9]) }));
    expect(read.ok && read.value.found).toEqual(tile('s1', 2, 3, 4, 0x3c00));
    expect(read.ok && read.value.missing).toBeUndefined();
  });

  it('R5 the tiles of a set come back in layer, tx, ty order as numbers (layer 10 after layer 2), and only that set\'s', async () => {
    const { database } = open();
    await database.run(ALL, 'readwrite', async (tx) => {
      for (const [layer, x, y] of [[10, 0, 0], [2, 1, 0], [2, 0, 11], [2, 0, 2], [0, 5, 5]] as const) await tx.put('brushTiles', tile('s1', layer, x, y));
      await tx.put('brushTiles', tile('s2', 0, 0, 0));
    });
    const listed = await database.run(ALL, 'readonly', (tx) => tx.listTilesOfSet('s1'));
    expect(listed.ok && listed.value.map((entry) => [entry.layerIndex, entry.tx, entry.ty])).toEqual([[0, 5, 5], [2, 0, 2], [2, 0, 11], [2, 1, 0], [10, 0, 0]]);
  });

  it('R5 removeTilesOfSet removes that set\'s tiles, those put earlier in the run too, and no other set\'s', async () => {
    const { database } = open();
    await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('brushTiles', tile('s1', 0, 0, 0));
      await tx.put('brushTiles', tile('s2', 0, 0, 0));
    });
    const result = await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('brushTiles', tile('s1', 1, 1, 1));
      await tx.removeTilesOfSet('s1');
      return { s1: await tx.listTilesOfSet('s1'), s2: await tx.listTilesOfSet('s2') };
    });
    expect(result.ok && [result.value.s1.length, result.value.s2.length]).toEqual([0, 1]);
  });

  it('R5 a tile whose set does not exist is accepted, as IndexedDB accepts it', async () => {
    const { database } = open();
    const saved = await database.run(ALL, 'readwrite', (tx) => tx.put('brushTiles', tile('ghost', 0, 0, 0)));
    expect(saved.ok).toBe(true);
  });

  it('R5 a tile removed by its key is gone', async () => {
    const { database } = open();
    await database.run(ALL, 'readwrite', (tx) => tx.put('brushTiles', tile('s1', 0, 0, 0)));
    await database.run(ALL, 'readwrite', (tx) => tx.remove('brushTiles', ['s1', 0, 0, 0]));
    const read = await database.run(ALL, 'readonly', (tx) => tx.get('brushTiles', ['s1', 0, 0, 0]));
    expect(read).toEqual({ ok: true, value: undefined });
  });
});

describe('createDesktopProjectsDatabase runs and damaged records (storage-backends R7, R9)', () => {
  it('R7 a run that throws saves nothing and a StoreAbort comes back as its own error', async () => {
    const { bridge, database } = open();
    const result = await database.run(ALL, 'readwrite', async (tx) => {
      await tx.put('projects', project('a', '2026-01-01T00:00:00.000Z'));
      throw new StoreAbort(storeFailure('not-found', 'That project no longer exists.').error);
    });
    expect(result).toEqual(storeFailure('not-found', 'That project no longer exists.'));
    expect(await bridge.get('projects', 'a')).toBeNull();
  });

  it('R7 a reading run cannot write, and a commit the disk refuses comes back as "quota-exceeded"', async () => {
    const { bridge, database } = open();
    expect(await database.run(ALL, 'readonly', (tx) => tx.put('projects', project('a', '2026-01-01T00:00:00.000Z')))).toMatchObject({ ok: false });
    bridge.failNextCommit('no-space');
    expect(await database.run(ALL, 'readwrite', (tx) => tx.put('projects', project('a', '2026-01-01T00:00:00.000Z')))).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
  });

  it('R9 a project or set whose stored bytes are not valid JSON is read as a bare { id } record so it is listed as unreadable and can be deleted; damaged settings read as empty', async () => {
    const { bridge, database } = open();
    const garbage = Uint8Array.from([0xff, 0x00, 0x7b]);
    await bridge.commit([
      { op: 'put', collection: 'projects', key: 'broken', sort: '2026-05-01T00:00:00.000Z', value: garbage },
      { op: 'put', collection: 'projects', key: 'fine', sort: '2026-01-01T00:00:00.000Z', value: new TextEncoder().encode('{"id":"fine","updatedAt":"2026-01-01T00:00:00.000Z"}') },
      { op: 'put', collection: 'sets', key: 'bad-set', parent: 'fine', value: garbage },
      { op: 'put', collection: 'settings', key: 'app', value: garbage },
    ]);
    const result = await database.run(ALL, 'readonly', async (tx) => ({
      one: await tx.get('projects', 'broken'),
      list: await tx.listProjectsNewestFirst(),
      sets: await tx.listSetsOfProject('fine'),
      settings: await tx.get('settings', 'app'),
    }));
    expect(result).toMatchObject({ ok: true, value: { one: { id: 'broken' }, settings: {} } });
    expect(result.ok && result.value.list.map((record) => record.id)).toEqual(['broken', 'fine']);
    expect(result.ok && result.value.sets).toEqual([{ id: 'bad-set', projectId: 'fine' }]);
  });

  it('R9 a stored tile of the wrong size fails the run as "corrupt" instead of reading as nothing', async () => {
    const { bridge, database } = open();
    await bridge.commit([{ op: 'put', collection: 'brushTiles', key: 's1/0/0/0', parent: 's1', value: new Uint8Array(100) }]);
    const result = await database.run(ALL, 'readonly', (tx) => tx.get('brushTiles', ['s1', 0, 0, 0]));
    expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
  });

  it('R4 close does nothing harmful and the database keeps working', async () => {
    const { database } = open();
    database.close();
    expect((await database.run(ALL, 'readonly', (tx) => tx.get('projects', 'x'))).ok).toBe(true);
  });
});

/** The records a bridge holds after its commits, as `collection/key`: JSON payloads as their text (so field order shows), binary ones by hash. */
function recordCommits(bridge: ReturnType<typeof createMemoryRecordBridge>) {
  const records = new Map<string, { parent?: string; sort?: string; value: Uint8Array }>();
  const commit = bridge.commit.bind(bridge);
  bridge.commit = async (ops) => {
    await commit(ops);
    for (const op of ops) {
      if (op.op === 'put') records.set(`${op.collection}/${op.key}`, { ...(op.parent !== undefined && { parent: op.parent }), ...(op.sort !== undefined && { sort: op.sort }), value: op.value });
      else if (op.op === 'remove') records.delete(`${op.collection}/${op.key}`);
      else for (const [name, record] of [...records]) if (name.startsWith(`${op.collection}/`) && record.parent === op.parent) records.delete(name);
    }
  };
  return async () =>
    Object.fromEntries(
      await Promise.all(
        [...records]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(async ([name, { value, ...rest }]) => [name, { ...rest, payload: /^(brushTiles|thumbnails)\//.test(name) ? await toPlain(new Uint8Array(value)) : text(value) }] as const),
      ),
    );
}

describe('the stored format on the desktop record store (storage-backends R5)', () => {
  it('storage-backends R5 every write method leaves the recorded collections, keys, parents, sort values and payload bytes', async () => {
    const { bridge, database } = open();
    const dump = recordCommits(bridge);
    let counter = 0;
    let time = Date.parse('2026-10-18T10:00:00.000Z');
    const store = createBrowserProjectStore({ database, blobs: createMemoryBlobStore(), newId: () => `id-${++counter}`, now: () => new Date(time) });
    await runStoredFormatScript({ store, advance: (seconds) => void (time += seconds * 1000) });
    expect(await dump()).toEqual(readGolden('desktopRecords.json'));
  });
});

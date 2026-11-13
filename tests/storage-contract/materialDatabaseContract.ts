import { describe, expect, it } from 'vitest';
import { StoreAbort, storeFailure } from '../../src/projects';
import type { MaterialDatabase } from '../../src/materialgen/storage/materialDatabase';
import type { MaterialRecord } from '../../src/materialgen/storage/materialRecord';

const record = (id: string, updatedAt: string): MaterialRecord => ({ id, name: `Material ${id}`, updatedAt }) as unknown as MaterialRecord;
const ALL = ['projects', 'thumbnails', 'settings'] as never;

/** What a backend must do so the material store above it behaves the same (storage-backends R4, R16): run once per backend. */
export function describeMaterialDatabaseContract(name: string, open: () => Promise<MaterialDatabase>): void {
  describe(`${name}: material database contract`, () => {
    it('R4 a project is read back equal by id, undefined when missing, and listed newest change first with equal times by id largest first', async () => {
      const database = await open();
      await database.run(ALL, 'readwrite', async (tx) => {
        await tx.putProject(record('a', '2026-01-01T00:00:00.000Z'));
        await tx.putProject(record('b', '2026-03-01T00:00:00.000Z'));
        await tx.putProject(record('c', '2026-03-01T00:00:00.000Z'));
      });
      const read = await database.run(ALL, 'readonly', async (tx) => ({ one: await tx.get('projects', 'b'), none: await tx.get('projects', 'z'), list: (await tx.listProjectsNewestFirst()) as { id: string }[] }));
      expect(read.ok && read.value.one).toEqual(record('b', '2026-03-01T00:00:00.000Z'));
      expect(read.ok && read.value.none).toBeUndefined();
      expect(read.ok && read.value.list.map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
    });

    it('R4 putting a project again replaces it and moves it in the list', async () => {
      const database = await open();
      await database.run(ALL, 'readwrite', async (tx) => {
        await tx.putProject(record('a', '2026-01-01T00:00:00.000Z'));
        await tx.putProject(record('b', '2026-02-01T00:00:00.000Z'));
      });
      await database.run(ALL, 'readwrite', (tx) => tx.putProject({ ...record('a', '2026-05-01T00:00:00.000Z'), name: 'Renamed' } as unknown as MaterialRecord));
      const listed = await database.run(ALL, 'readonly', async (tx) => (await tx.listProjectsNewestFirst()) as { id: string; name: string }[]);
      expect(listed.ok && listed.value.map((entry) => [entry.id, entry.name])).toEqual([['a', 'Renamed'], ['b', 'Material b']]);
    });

    it('R4 settings and a thumbnail round-trip, and removing takes them out', async () => {
      const database = await open();
      await database.run(ALL, 'readwrite', async (tx) => {
        await tx.putAt('settings', 'app', { previewPrefs: { mesh: 'ball' } });
        await tx.putAt('thumbnails', 'a', new Blob([Uint8Array.from([5, 6])], { type: 'image/jpeg' }));
      });
      const read = await database.run(ALL, 'readonly', async (tx) => ({ settings: await tx.get('settings', 'app'), thumbnail: await tx.get('thumbnails', 'a') }));
      expect(read.ok && read.value.settings).toEqual({ previewPrefs: { mesh: 'ball' } });
      expect(read.ok && [...new Uint8Array(await read.value.thumbnail!.arrayBuffer())]).toEqual([5, 6]);
      await database.run(ALL, 'readwrite', async (tx) => {
        await tx.remove('thumbnails', 'a');
        await tx.remove('settings', 'app');
        await tx.remove('projects', 'never-there');
      });
      const after = await database.run(ALL, 'readonly', async (tx) => [await tx.get('thumbnails', 'a'), await tx.get('settings', 'app')]);
      expect(after).toEqual({ ok: true, value: [undefined, undefined] });
    });

    it('R7 a run that throws keeps none of its writes, a StoreAbort comes back as its own error, and a writing run sees its own writes', async () => {
      const database = await open();
      await database.run(ALL, 'readwrite', (tx) => tx.putProject(record('keep', '2026-01-01T00:00:00.000Z')));
      const thrown = await database.run(ALL, 'readwrite', async (tx) => {
        await tx.remove('projects', 'keep');
        throw new Error('boom');
      });
      expect(thrown.ok).toBe(false);
      const stopped = await database.run(ALL, 'readwrite', async (tx) => {
        await tx.remove('projects', 'keep');
        throw new StoreAbort(storeFailure('not-found', 'Gone.').error);
      });
      expect(stopped).toEqual(storeFailure('not-found', 'Gone.'));
      const seen = await database.run(ALL, 'readwrite', async (tx) => {
        await tx.putProject(record('own', '2026-02-01T00:00:00.000Z'));
        return { own: await tx.get('projects', 'own'), ids: ((await tx.listProjectsNewestFirst()) as { id: string }[]).map((entry) => entry.id) };
      });
      expect(seen).toEqual({ ok: true, value: { own: record('own', '2026-02-01T00:00:00.000Z'), ids: ['own', 'keep'] } });
    });
  });
}

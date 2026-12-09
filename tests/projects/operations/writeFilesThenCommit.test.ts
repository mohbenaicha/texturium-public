// P4-S2 (S2.1): files first, then one record commit; what each outcome deletes, and in which order.
import { describe, expect, it, vi } from 'vitest';
import type { StoreContext } from '../../../src/projects/operations/storeContext';
import { writeFilesThenCommit, type CommitDecision } from '../../../src/projects/operations/writeFilesThenCommit';
import type { RecordTransaction } from '../../../src/projects/storage/indexedDbRecords';
import { StoreAbort, storeFailure } from '../../../src/projects/storeError';
import { bytes, createTestStore } from '../store/storeFixtures';

const PROJECT = 'project-1';
const FILES = [
  { key: 'pictures/a.png', content: bytes(1) },
  { key: 'pictures/b.png', content: bytes(2) },
  { key: 'pictures/c.png', content: bytes(3) },
];
const OBSOLETE = ['pictures/old-1.png', 'pictures/old-2.png'];

async function setUp() {
  const { database, blobs } = await createTestStore();
  for (const key of OBSOLETE) await blobs.put(PROJECT, key, bytes(9));
  const context: StoreContext = { database, blobs, newId: () => 'id', now: () => new Date(0) };
  const log: string[] = [];
  const put = blobs.put.bind(blobs);
  vi.spyOn(blobs, 'put').mockImplementation((projectId, key, blob) => {
    log.push(`put ${key}`);
    return put(projectId, key, blob);
  });
  const remove = blobs.delete.bind(blobs);
  const deletes = vi.spyOn(blobs, 'delete').mockImplementation((projectId, key) => {
    log.push(`delete ${key}`);
    return remove(projectId, key);
  });
  const commit = (decision: Partial<CommitDecision<string>> = {}) =>
    vi.fn(async (tx: RecordTransaction): Promise<CommitDecision<string>> => {
      log.push('commit');
      await tx.put('projects', { id: PROJECT } as never);
      return { value: 'done', obsoleteKeys: OBSOLETE, ...decision };
    });
  const storedRecord = () => database.run(['projects'], 'readonly', (tx) => tx.get('projects', PROJECT));
  return { context, blobs, log, deletes, commit, storedRecord, files: () => blobs.list(PROJECT) };
}

const PUTS = FILES.map((file) => `put ${file.key}`);
const NEWEST_FIRST = [...FILES].reverse().map((file) => `delete ${file.key}`);

describe('S2.1 writeFilesThenCommit', () => {
  it('S2.1 writes the files in order, commits, then deletes the obsolete keys and answers the value', async () => {
    const test = await setUp();
    expect(await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], test.commit())).toEqual({ ok: true, value: 'done' });
    expect(test.log).toEqual([...PUTS, 'commit', ...OBSOLETE.map((key) => `delete ${key}`)]);
    expect(await test.files()).toEqual(FILES.map((file) => file.key));
    expect(await test.storedRecord()).toEqual({ ok: true, value: { id: PROJECT } });
  });

  it('S2.1 a refused write deletes the files already written, the newest first, answers that error and does not commit', async () => {
    const test = await setUp();
    const refused = storeFailure('quota-exceeded', 'full');
    vi.mocked(test.blobs.put).mockImplementation(async (projectId, key) => {
      test.log.push(`put ${key}`);
      return key === FILES[2]!.key ? refused : { ok: true, value: undefined };
    });
    const commit = test.commit();
    expect(await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], commit)).toEqual(refused);
    expect(test.log).toEqual([...PUTS, `delete ${FILES[1]!.key}`, `delete ${FILES[0]!.key}`]);
    expect(commit).not.toHaveBeenCalled();
  });

  it('S2.1 a refused commit deletes every new file, the newest first, answers its error and keeps the obsolete files', async () => {
    const test = await setUp();
    const result = await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], async (tx) => {
      await tx.put('projects', { id: PROJECT } as never);
      throw new StoreAbort({ code: 'not-found', message: 'gone' });
    });
    expect(result).toEqual({ ok: false, error: { code: 'not-found', message: 'gone' } });
    expect(test.log).toEqual([...PUTS, ...NEWEST_FIRST]);
    expect(await test.files()).toEqual(OBSOLETE);
    expect(await test.storedRecord()).toEqual({ ok: true, value: undefined });
  });

  it('S2.1 discardNewFiles deletes every new file, the newest first, no obsolete one, and still answers the value', async () => {
    const test = await setUp();
    expect(await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], test.commit({ discardNewFiles: true }))).toEqual({ ok: true, value: 'done' });
    expect(test.log).toEqual([...PUTS, 'commit', ...NEWEST_FIRST]);
    expect(await test.files()).toEqual(OBSOLETE);
  });

  it('S2.1 what a delete answers is ignored: the rest are still deleted and the outcome is the same', async () => {
    const test = await setUp();
    test.deletes.mockImplementation(async (_projectId, key) => {
      test.log.push(`delete ${key}`);
      return storeFailure('storage-unavailable', 'no');
    });
    expect(await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], test.commit())).toEqual({ ok: true, value: 'done' });
    expect(test.log.slice(-2)).toEqual(OBSOLETE.map((key) => `delete ${key}`));
    test.log.length = 0;
    const result = await writeFilesThenCommit(test.context, PROJECT, FILES, ['projects'], async () => {
      throw new StoreAbort({ code: 'not-found', message: 'gone' });
    });
    expect(result).toEqual({ ok: false, error: { code: 'not-found', message: 'gone' } });
    expect(test.log).toEqual([...PUTS, ...NEWEST_FIRST]);
  });

  it('S2.1 with no files the commit runs alone', async () => {
    const test = await setUp();
    expect(await writeFilesThenCommit(test.context, PROJECT, [], ['projects'], test.commit({ obsoleteKeys: [] }))).toEqual({ ok: true, value: 'done' });
    expect(test.log).toEqual(['commit']);
  });
});

import { describe, expect, it } from 'vitest';
import { storeFailure } from '../../../src/projects/storeError';
import { abortNotFound, readProjectOrAbort, storeSucceeded, timestampOf, touchProject, valueOrAbort, type StoreContext } from '../../../src/projects/operations/storeContext';
import { createTestStore, sampleNewProject } from '../store/storeFixtures';

// The context a store operation works with, over the test store's database and files, with a clock the test sets.
async function contextAt(isoTime: string) {
  const test = await createTestStore();
  let clock = new Date(isoTime);
  const context: StoreContext = { database: test.database, blobs: test.blobs, newId: () => 'fixed-id', now: () => clock };
  return { ...test, context, setClock: (next: string) => void (clock = new Date(next)) };
}

describe('timestampOf and storeSucceeded', () => {
  it('projects R7 a stamp is the context clock as an ISO string, so the list can order projects by change', async () => {
    const { context } = await contextAt('2026-10-20T08:30:15.250Z');
    expect(timestampOf(context)).toBe('2026-10-20T08:30:15.250Z');
  });

  it('projects R3 the shared success result is ok with no value', () => {
    expect(storeSucceeded).toEqual({ ok: true, value: undefined });
  });
});

describe('valueOrAbort and abortNotFound', () => {
  it('projects R3 a successful result gives its value and the work is kept', async () => {
    const { database, store } = await contextAt('2026-10-20T08:00:00.000Z');
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    const result = await database.run(['projects'], 'readonly', async (tx) => valueOrAbort({ ok: true as const, value: (await tx.get('projects', created.value.id))?.['name'] }));
    expect(result).toEqual({ ok: true, value: 'Skarrik helmet' });
  });

  it('projects R3 a failed result stops the work with that failure and undoes what the work had written', async () => {
    const { database } = await contextAt('2026-10-20T08:00:00.000Z');
    const result = await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', { id: 'half-written' } as never);
      return valueOrAbort(storeFailure('corrupt', 'bad record'));
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'corrupt', message: 'bad record' } });
    expect(await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'half-written'))).toEqual({ ok: true, value: undefined });
  });

  it('projects R3 abortNotFound names what is gone and reports not-found', async () => {
    const { database } = await contextAt('2026-10-20T08:00:00.000Z');
    const result = await database.run(['projects'], 'readonly', async () => abortNotFound('projection set'));
    expect(result).toMatchObject({ ok: false, error: { code: 'not-found', message: 'That projection set no longer exists.' } });
  });
});

describe('readProjectOrAbort', () => {
  it('projects R3 reads a stored project, checked, with its fields as saved', async () => {
    const { database, store } = await contextAt('2026-10-20T08:00:00.000Z');
    const created = await store.createProject(sampleNewProject({ name: 'Visor' }));
    if (!created.ok) throw new Error('create failed');
    const read = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, created.value.id));
    expect(read).toEqual({ ok: true, value: created.value });
  });

  it('projects R3 an unknown id is not-found', async () => {
    const { database } = await contextAt('2026-10-20T08:00:00.000Z');
    const read = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, 'nope'));
    expect(read).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('projects R3 a project stored by a newer app is schema-too-new and a damaged one is corrupt', async () => {
    const { database } = await contextAt('2026-10-20T08:00:00.000Z');
    await database.run(['projects'], 'readwrite', async (tx) => {
      await tx.put('projects', { id: 'newer', schemaVersion: 99 } as never);
      await tx.put('projects', { id: 'damaged', schemaVersion: 2, name: 7 } as never);
    });
    const newer = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, 'newer'));
    const damaged = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, 'damaged'));
    expect(newer).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
    expect(damaged).toMatchObject({ ok: false, error: { code: 'corrupt' } });
  });
});

describe('touchProject', () => {
  it('projects R7 stamps the project with the clock so it moves to the top of the list, changing nothing else', async () => {
    const { context, store, setClock } = await contextAt('2026-10-20T08:00:00.000Z');
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    setClock('2026-10-20T09:00:00.000Z');
    await context.database.run(['projects'], 'readwrite', (tx) => touchProject(tx, context, created.value.id));
    const loaded = await store.loadProject(created.value.id);
    expect(loaded).toEqual({ ok: true, value: { ...created.value, updatedAt: '2026-10-20T09:00:00.000Z' } });
  });

  it('projects R3 applies the given change to the project before stamping it', async () => {
    const { context, store, setClock } = await contextAt('2026-10-20T08:00:00.000Z');
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    setClock('2026-10-20T09:00:00.000Z');
    await context.database.run(['projects'], 'readwrite', (tx) => touchProject(tx, context, created.value.id, (project) => ({ ...project, name: 'Changed', updatedAt: 'ignored' })));
    const loaded = await store.loadProject(created.value.id);
    expect(loaded.ok && [loaded.value.name, loaded.value.updatedAt]).toEqual(['Changed', '2026-10-20T09:00:00.000Z']);
  });

  it('projects R3 a project that is not there is left alone: nothing is created and the change is not called', async () => {
    const { context, database } = await contextAt('2026-10-20T08:00:00.000Z');
    let called = false;
    const result = await database.run(['projects'], 'readwrite', (tx) =>
      touchProject(tx, context, 'nope', (project) => {
        called = true;
        return project;
      }),
    );
    expect(result).toEqual({ ok: true, value: undefined });
    expect(called).toBe(false);
    expect(await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'nope'))).toEqual({ ok: true, value: undefined });
  });

  it('projects R3 a project that cannot be read is left as stored, not overwritten', async () => {
    const { context, database } = await contextAt('2026-10-20T08:00:00.000Z');
    const stored = { id: 'newer', schemaVersion: 99, extra: 'kept' };
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', stored as never));
    const result = await database.run(['projects'], 'readwrite', (tx) => touchProject(tx, context, 'newer'));
    expect(result.ok).toBe(true);
    expect(await database.run(['projects'], 'readonly', (tx) => tx.get('projects', 'newer'))).toEqual({ ok: true, value: stored });
  });
});

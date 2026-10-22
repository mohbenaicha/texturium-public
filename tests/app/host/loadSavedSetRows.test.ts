import { describe, expect, it, vi } from 'vitest';
import { loadSavedSetRows } from '../../../src/app/host/loadSavedSetRows';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleProjectRecord } from '../../projects/projectFixtures';
import { sampleNewSet } from '../../projects/store/storeFixtures';

const savedSet = (id: string, createdAt: string): SavedSetRecord => ({ ...sampleNewSet(id), createdAt, schemaVersion: 1, projectId: 'id-1' });

function store(sets: Record<string, SavedSetRecord | string>, setIds: string[]) {
  return {
    loadProject: vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), setIds } })),
    loadSet: vi.fn(async (id: string) => {
      const found = sets[id];
      if (found === undefined) return { ok: false as const, error: { code: 'not-found' as const, message: 'no such set' } };
      return typeof found === 'string' ? { ok: false as const, error: { code: 'corrupt' as const, message: found } } : { ok: true as const, value: found };
    }),
  };
}

describe('loadSavedSetRows (mode R31)', () => {
  it('R31 lists the sets newest first by creation time', async () => {
    const rows = await loadSavedSetRows(
      store({ a: savedSet('a', '2026-10-18T10:00:00Z'), b: savedSet('b', '2026-10-20T10:00:00Z'), c: savedSet('c', '2026-10-19T10:00:00Z') }, ['a', 'b', 'c']),
      'id-1',
    );
    expect(rows.map((row) => (row.ok ? row.set.id : row.setId))).toEqual(['b', 'c', 'a']);
  });

  it('R31 an unreadable set is a row with its message, listed after the readable ones, and the others still list', async () => {
    const rows = await loadSavedSetRows(store({ a: savedSet('a', '2026-10-18T10:00:00Z'), bad: 'The stored set is damaged.' }, ['bad', 'a']), 'id-1');
    expect(rows).toEqual([
      expect.objectContaining({ ok: true }),
      { ok: false, setId: 'bad', message: 'The stored set is damaged.' },
    ]);
  });

  it('R31 a project with no sets gives no rows', async () => {
    expect(await loadSavedSetRows(store({}, []), 'id-1')).toEqual([]);
  });

  it('R31 a project that cannot be loaded gives no rows', async () => {
    const failing = { loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found' as const, message: 'gone' } })), loadSet: vi.fn() };
    expect(await loadSavedSetRows(failing, 'id-1')).toEqual([]);
    expect(failing.loadSet).not.toHaveBeenCalled();
  });
});

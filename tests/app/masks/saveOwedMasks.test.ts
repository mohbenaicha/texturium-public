import { describe, expect, it, vi } from 'vitest';
import type { PixelImage } from '../../../src/materialMasks';
import type { MasksControllerPorts } from '../../../src/app/masks/masksControllerParts';
import { createOwedWrites, saveOwedMasks } from '../../../src/app/masks/saveOwedMasks';
import type { ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';

const MAP: PixelImage = { width: 1, height: 1, channels: 1, data: new Uint8Array(1) };
const RECORD = { setId: 's', roughPictureId: 'r', metalPictureId: 'm' } as ProjectMasksRecord;
const SNAPSHOT = { record: RECORD, maps: { rough: MAP, metal: MAP } };

function ports() {
  const store = {
    saveMasks: vi.fn(async () => ({ ok: true as const, value: undefined })),
    loadProject: vi.fn(async () => ({ ok: true as const, value: { pictures: [{ id: 'r' }, { id: 'm' }], slots: [] } })),
    rewriteGeneratedPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
  return { store, ports: { store, projectId: 'p', materials: () => [], encodeGrey: async () => new Blob(['png']) } as unknown as MasksControllerPorts };
}

describe('createOwedWrites (mask-bake-session R11)', () => {
  it('mask-bake-session R11 take empties the ledger and putBack restores it together with what was flagged since', () => {
    const owed = createOwedWrites();
    owed.markEdit(['rough']);
    const taken = owed.take();
    expect(taken).toMatchObject({ maps: ['rough'], record: true });
    expect(owed.take()).toMatchObject({ maps: [], record: false });
    owed.markEdit(['metal']);
    taken.putBack();
    expect(owed.take()).toMatchObject({ maps: ['metal', 'rough'], record: true });
    owed.markEdit([]);
    expect(owed.take()).toMatchObject({ maps: [], record: true });
  });
});

describe('saveOwedMasks (mask-bake-session R11)', () => {
  it('mask-bake-session R11 writes the owed picture, then the latest record, and answers its picture ids', async () => {
    const h = ports();
    const latest = { ...RECORD, setId: 'edited' };
    expect(await saveOwedMasks(h.ports, SNAPSHOT, { maps: ['rough'], record: true }, false, () => latest)).toEqual({ rough: 'r', metal: 'm' });
    expect(h.store.rewriteGeneratedPicture).toHaveBeenCalledTimes(1);
    expect(h.store.saveMasks).toHaveBeenCalledWith('p', latest);
  });

  it('mask-bake-session R11 an ended record, or nothing owed, writes no record; a refused write answers failed', async () => {
    const h = ports();
    expect(await saveOwedMasks(h.ports, SNAPSHOT, { maps: ['rough'], record: true }, false, () => null)).toBe('nothing');
    expect(await saveOwedMasks(h.ports, SNAPSHOT, { maps: [], record: false }, true, () => RECORD)).toBe('nothing');
    expect(h.store.saveMasks).not.toHaveBeenCalled();
    h.store.saveMasks.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } } as never);
    expect(await saveOwedMasks(h.ports, SNAPSHOT, { maps: [], record: true }, false, () => RECORD)).toBe('failed');
  });
});

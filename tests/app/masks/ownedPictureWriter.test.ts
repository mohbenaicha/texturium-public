import { describe, expect, it, vi } from 'vitest';
import { writeOwnedPictures, type OwnedMaps } from '../../../src/app/masks/ownedPictureWriter';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';

const MAPS: OwnedMaps = { rough: { width: 4, height: 4, channels: 1, data: new Uint8Array(16).fill(10) }, metal: { width: 4, height: 4, channels: 1, data: new Uint8Array(16).fill(20) } };
const MATERIALS = [{ materialIndex: 0, materialName: 'M0' }, { materialIndex: 1, materialName: 'M1' }];

const picture = (id: string, channel: PictureRecord['channel']): PictureRecord => ({ id, channel, blobKey: `pictures/${id}.png`, width: 4, height: 4, createdAt: 't', origin: { kind: 'masks', setId: 's' } });
const slot = (materialIndex: number, channel: SlotRecord['channel'], pictureId: string): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel, pictureId });

function fakeStore(project: { pictures: PictureRecord[]; slots: SlotRecord[] }) {
  let counter = 0;
  return {
    loadProject: vi.fn(async () => ({ ok: true as const, value: project })),
    saveGeneratedPicture: vi.fn(async (_projectId: string, _png: Blob, input: { channel: 'rough' | 'metal' }) => ({ ok: true as const, value: picture(`new-${input.channel}-${++counter}`, input.channel) })),
    rewriteGeneratedPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };
}

const deps = (store: ReturnType<typeof fakeStore>) => ({ store: store as never, projectId: 'p', materials: MATERIALS, encode: vi.fn(async (map: { data: Uint8Array }) => new Blob([map.data.slice()])) });

describe('writeOwnedPictures (mask-mode R14)', () => {
  it('mask-mode R14 a first bake creates both pictures with the masks origin at the labels size and applies them to every material', async () => {
    const store = fakeStore({ pictures: [], slots: [] });
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: null, metal: null }, maps: MAPS, applyTo: 'all' });
    expect(result).toEqual({ ok: true, value: { rough: 'new-rough-1', metal: 'new-metal-2' } });
    expect(store.saveGeneratedPicture).toHaveBeenCalledWith('p', expect.any(Blob), { channel: 'rough', width: 4, height: 4, origin: { kind: 'masks', setId: 's' } });
    expect(store.applyPicture).toHaveBeenCalledWith('p', 'new-rough-1', MATERIALS);
    expect(store.applyPicture).toHaveBeenCalledWith('p', 'new-metal-2', MATERIALS);
  });

  it('mask-mode R14 an edit rewrites the two pictures in place: same ids, no new picture, no slot change', async () => {
    const store = fakeStore({ pictures: [picture('r', 'rough'), picture('m', 'metal')], slots: [slot(0, 'rough', 'r'), slot(0, 'metal', 'm')] });
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: 'r', metal: 'm' }, maps: MAPS, applyTo: 'empty' });
    expect(result).toEqual({ ok: true, value: { rough: 'r', metal: 'm' } });
    expect(store.rewriteGeneratedPicture).toHaveBeenCalledTimes(2);
    expect(store.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(store.applyPicture).not.toHaveBeenCalled();
  });

  it('mask-mode R14 a picture the user deleted is recreated and applied only to slots that are empty; a slot pointing at another picture is left alone', async () => {
    const store = fakeStore({ pictures: [picture('m', 'metal'), picture('other', 'rough')], slots: [slot(1, 'rough', 'other'), slot(0, 'metal', 'm'), slot(1, 'metal', 'm')] });
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: 'gone', metal: 'm' }, maps: MAPS, applyTo: 'empty' });
    expect(result).toEqual({ ok: true, value: { rough: 'new-rough-1', metal: 'm' } });
    expect(store.applyPicture).toHaveBeenCalledTimes(1);
    expect(store.applyPicture).toHaveBeenCalledWith('p', 'new-rough-1', [MATERIALS[0]]);
  });

  it('mask-mode R14 an owned picture recorded as null is recreated like a deleted one', async () => {
    const store = fakeStore({ pictures: [picture('r', 'rough')], slots: [] });
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: 'r', metal: null }, maps: MAPS, applyTo: 'empty' });
    expect(result.ok && result.value).toEqual({ rough: 'r', metal: 'new-metal-1' });
    expect(store.applyPicture).toHaveBeenCalledWith('p', 'new-metal-1', MATERIALS);
  });

  it('mask-mode R14 a rewrite that fails leaves the failure to the caller and keeps the old picture', async () => {
    const store = fakeStore({ pictures: [picture('r', 'rough'), picture('m', 'metal')], slots: [] });
    store.rewriteGeneratedPicture.mockResolvedValueOnce({ ok: false, error: { code: 'quota-exceeded', message: 'full' } } as never);
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: 'r', metal: 'm' }, maps: MAPS, applyTo: 'empty' });
    expect(result.ok).toBe(false);
  });

  it('mask-mode R14 a bake whose pictures were saved but could not be applied still reports the ids, with a not-applied flag', async () => {
    const store = fakeStore({ pictures: [], slots: [] });
    store.applyPicture.mockResolvedValue({ ok: false, error: { code: 'corrupt', message: 'x' } } as never);
    const result = await writeOwnedPictures(deps(store), { setId: 's', ids: { rough: null, metal: null }, maps: MAPS, applyTo: 'all' });
    expect(result).toEqual({ ok: true, value: { rough: 'new-rough-1', metal: 'new-metal-2' }, notApplied: true });
  });
});

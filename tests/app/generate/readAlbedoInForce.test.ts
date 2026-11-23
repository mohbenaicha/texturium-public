import { describe, expect, it, vi } from 'vitest';
import { describeAlbedoInForce, albedoSceneKey } from '../../../src/app/generate/describeAlbedoInForce';
import { readAlbedoInForce, type SourceMaterial } from '../../../src/app/generate/readAlbedoInForce';

const PNG = new Blob(['png']);
const picture = (id: string, width = 8, height = 8) => ({ id, channel: 'albedo' as const, blobKey: `pictures/${id}.png`, width, height, createdAt: '2026-11-20T10:00:00.000Z' });
const slot = (materialIndex: number, pictureId: string) => ({ channel: 'albedo' as const, materialIndex, materialName: `M${materialIndex}`, pictureId });
const own = (index: number): SourceMaterial => ({ materialIndex: index, materialName: `M${index}`, ownImages: { albedo: `${index}:albedo` } });
const bare = (index: number): SourceMaterial => ({ materialIndex: index, materialName: `M${index}` });
const readers = () => ({ readPictureBlob: vi.fn(async () => PNG), readModelAlbedo: vi.fn(async () => ({ blob: PNG, width: 16, height: 16 })) });

describe('readAlbedoInForce (textures R24, R25; normal-map R7; mask-generation R4)', () => {
  it('textures R24 an override picture on every material is the albedo in force, read from the store', async () => {
    const r = readers();
    const project = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] } as never;
    expect(await readAlbedoInForce(project, [own(0), own(1)], r)).toEqual({ ok: true, value: { id: 'a', blob: PNG, width: 8, height: 8 } });
    expect(r.readPictureBlob).toHaveBeenCalledWith('pictures/a.png');
    expect(r.readModelAlbedo).not.toHaveBeenCalled();
  });

  it('textures R24 with no override the model\'s own albedo is in force, with a null id and its own size', async () => {
    const r = readers();
    expect(await readAlbedoInForce({ pictures: [], slots: [] }, [own(0)], r)).toEqual({ ok: true, value: { id: null, blob: PNG, width: 16, height: 16 } });
    expect(r.readModelAlbedo).toHaveBeenCalledWith(0);
  });

  it('textures R24 two materials with an own albedo each are two images, so none is the one in force', async () => {
    expect(await readAlbedoInForce({ pictures: [], slots: [] }, [own(0), own(1)], readers())).toEqual({ ok: false, reason: 'none' });
  });

  it('textures R24 materials that disagree (one overridden, one not) have no one albedo in force', async () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a')] } as never;
    expect(await readAlbedoInForce(project, [own(0), own(1)], readers())).toEqual({ ok: false, reason: 'none' });
  });

  it('textures R24 a model with no albedo of its own and no override has none', async () => {
    expect(await readAlbedoInForce({ pictures: [], slots: [] }, [bare(0)], readers())).toEqual({ ok: false, reason: 'none' });
  });

  it('textures R25 a picture file that is gone, a model image that cannot be read, or no model reader is unreadable, not none', async () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a')] } as never;
    expect(await readAlbedoInForce(project, [own(0)], { ...readers(), readPictureBlob: async () => null })).toEqual({ ok: false, reason: 'unreadable' });
    expect(await readAlbedoInForce({ pictures: [], slots: [] }, [own(0)], { ...readers(), readModelAlbedo: async () => { throw new Error('decode'); } })).toEqual({ ok: false, reason: 'unreadable' });
    expect(await readAlbedoInForce({ pictures: [], slots: [] }, [own(0)], { readPictureBlob: async () => PNG })).toEqual({ ok: false, reason: 'unreadable' });
  });
});

describe('describeAlbedoInForce (normal-map R2, textures R24)', () => {
  const texture = (materialIndex: number, width: number, height: number) => ({ materialIndex, materialName: `M${materialIndex}`, channel: 'albedo', width, height, colorSpace: 'srgb', bytes: async () => PNG, thumbnail: async () => PNG }) as never;
  const materials = [{ index: 0, name: 'M0' }, { index: 1, name: 'M1' }] as never;
  const single = [{ index: 0, name: 'M0' }] as never;

  it('textures R24 the model\'s own albedo of a one-material model is in force and its squareness is known', () => {
    const square = describeAlbedoInForce({ pictures: [], slots: [] }, single, [texture(0, 4, 4)]);
    expect(square.inForce).toEqual({ kind: 'model', key: '0:albedo' });
    expect(square.square).toBe(true);
    expect(describeAlbedoInForce({ pictures: [], slots: [] }, single, [texture(0, 8, 4)]).square).toBe(false);
  });

  it('textures R24 a model with an own albedo on each of two materials is mixed, with no squareness', () => {
    expect(describeAlbedoInForce({ pictures: [], slots: [] }, materials, [texture(0, 4, 4), texture(1, 4, 4)])).toEqual({ inForce: { kind: 'mixed' }, square: null });
  });

  it('normal-map R2 no albedo anywhere is none, with no squareness', () => {
    expect(describeAlbedoInForce({ pictures: [], slots: [] }, materials, [])).toEqual({ inForce: { kind: 'none' }, square: null });
  });

  it('normal-map R2 the scene key changes with the image in force and with its squareness', () => {
    const a = albedoSceneKey({ inForce: { kind: 'picture', id: 'a' }, square: true });
    expect(albedoSceneKey({ inForce: { kind: 'picture', id: 'b' }, square: true })).not.toBe(a);
    expect(albedoSceneKey({ inForce: { kind: 'picture', id: 'a' }, square: false })).not.toBe(a);
    expect(albedoSceneKey({ inForce: { kind: 'none' }, square: null })).not.toBe(a);
  });
});

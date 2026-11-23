import { describe, expect, it, vi } from 'vitest';
import { describeImagesInForce, readImageInForce, type ImageMaterial } from '../../../src/app/textures/imagesInForce';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';

const picture = (id: string, channel: PictureRecord['channel'] = 'albedo'): PictureRecord => ({
  id, channel, blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' },
});
const slot = (materialIndex: number, pictureId: string, channel: SlotRecord['channel'] = 'albedo'): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel, pictureId });
const material = (index: number, ownImages: ImageMaterial['ownImages'] = {}): ImageMaterial => ({ materialIndex: index, materialName: `M${index}`, ownImages });
const NO_PICTURES = { pictures: [], slots: [] };

describe('describeImagesInForce (textures R24)', () => {
  it('textures R24 a model with only its own albedo on its one material has the image "model", no generated picture needed', () => {
    expect(describeImagesInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' })], 'albedo')).toEqual({ kind: 'model', key: 'tex-0' });
  });

  it('textures R24 two materials that share the same model image give that image', () => {
    expect(describeImagesInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' }), material(1, { albedo: 'tex-0' })], 'albedo')).toEqual({ kind: 'model', key: 'tex-0' });
  });

  it('textures R24 a generated picture on every material gives that picture, and an override beats the model image', () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] };
    expect(describeImagesInForce(project, [material(0, { albedo: 'tex-0' }), material(1)], 'albedo')).toEqual({ kind: 'picture', id: 'a' });
  });

  it('textures R24 an override on one material and the model image on another is mixed', () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a')] };
    expect(describeImagesInForce(project, [material(0), material(1, { albedo: 'tex-1' })], 'albedo')).toEqual({ kind: 'mixed' });
  });

  it('textures R24 two different model images, or one image on one material and none on the other, are mixed', () => {
    expect(describeImagesInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' }), material(1, { albedo: 'tex-1' })], 'albedo')).toEqual({ kind: 'mixed' });
    expect(describeImagesInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' }), material(1)], 'albedo')).toEqual({ kind: 'mixed' });
  });

  it('textures R24 no image on any material, or no material, is none', () => {
    expect(describeImagesInForce(NO_PICTURES, [material(0), material(1)], 'albedo')).toEqual({ kind: 'none' });
    expect(describeImagesInForce(NO_PICTURES, [], 'albedo')).toEqual({ kind: 'none' });
  });

  it('textures R24 each channel is judged on its own', () => {
    const project = { pictures: [picture('n', 'normal')], slots: [slot(0, 'n', 'normal')] };
    const materials = [material(0, { albedo: 'tex-0', rough: 'tex-r' })];
    expect(describeImagesInForce(project, materials, 'normal')).toEqual({ kind: 'picture', id: 'n' });
    expect(describeImagesInForce(project, materials, 'rough')).toEqual({ kind: 'model', key: 'tex-r' });
    expect(describeImagesInForce(project, materials, 'metal')).toEqual({ kind: 'none' });
  });

  it('textures R24 a slot whose picture is gone does not count', () => {
    const project = { pictures: [], slots: [slot(0, 'gone')] };
    expect(describeImagesInForce(project, [material(0, { albedo: 'tex-0' })], 'albedo')).toEqual({ kind: 'model', key: 'tex-0' });
  });
});

describe('readImageInForce (textures R25)', () => {
  const pixels = (value: number) => ({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(value) });
  const deps = () => ({
    readPicture: vi.fn(async (id: string) => pixels(id === 'a' ? 10 : 20)),
    readModelImage: vi.fn(async () => pixels(99)),
  });

  it('textures R25 returns the override picture pixels when a slot has one', async () => {
    const d = deps();
    const image = await readImageInForce({ pictures: [picture('a')], slots: [slot(0, 'a')] }, [material(0, { albedo: 'tex-0' })], 0, 'albedo', d);
    expect(image?.data[0]).toBe(10);
    expect(d.readModelImage).not.toHaveBeenCalled();
  });

  it('textures R25 returns the model own image at its own size when there is no override', async () => {
    const d = deps();
    const image = await readImageInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' })], 0, 'albedo', d);
    expect(image).toEqual(pixels(99));
    expect(d.readPicture).not.toHaveBeenCalled();
  });

  it('textures R25 returns null when the material has neither, or the model image cannot be decoded', async () => {
    const d = deps();
    expect(await readImageInForce(NO_PICTURES, [material(0)], 0, 'albedo', d)).toBeNull();
    d.readModelImage.mockRejectedValueOnce(new Error('bad image'));
    expect(await readImageInForce(NO_PICTURES, [material(0, { albedo: 'tex-0' })], 0, 'albedo', d)).toBeNull();
  });
});

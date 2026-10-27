import { describe, expect, it } from 'vitest';
import { FieldProblem } from '../../../src/projects/records/fieldReaders';
import { pictureBlobKey, readPictures, readSlots, type PictureRecord } from '../../../src/projects/records/pictureRecords';

const picture = (id: string, overrides: Partial<PictureRecord> = {}): PictureRecord => ({
  id,
  channel: 'albedo',
  blobKey: pictureBlobKey(id),
  width: 2048,
  height: 2048,
  createdAt: '2026-10-26T10:00:00.000Z',
  origin: { kind: 'bake', setId: 'set-1' },
  ...overrides,
});

describe('pictureBlobKey', () => {
  it('textures R17 puts a picture file in the pictures folder under its id', () => {
    expect(pictureBlobKey('abc')).toBe('pictures/abc.png');
  });
});

describe('readPictures (strict)', () => {
  it('textures R17 reads well-formed pictures and drops unknown fields', () => {
    const read = readPictures([{ ...picture('p1'), extra: 1 }], 'pictures');
    expect(read).toEqual([picture('p1')]);
  });

  it('textures R17 a picture with a bad field makes the read fail naming the field', () => {
    expect(() => readPictures([{ ...picture('p1'), width: 0 }], 'pictures')).toThrow(FieldProblem);
    expect(() => readPictures([{ ...picture('p1'), channel: 'height' }], 'pictures')).toThrow(FieldProblem);
    expect(() => readPictures([{ ...picture('p1'), origin: { kind: 'upload', setId: 'x' } }], 'pictures')).toThrow(FieldProblem);
    expect(() => readPictures([{ ...picture('p1'), blobKey: '../x.png' }], 'pictures')).toThrow(FieldProblem);
  });

  it('textures R17 two pictures with one id make the read fail', () => {
    expect(() => readPictures([picture('p1'), picture('p1')], 'pictures')).toThrow(FieldProblem);
  });

  it('textures R17 a missing list makes the read fail', () => {
    expect(() => readPictures(undefined, 'pictures')).toThrow(FieldProblem);
  });
});

describe('readSlots (lenient)', () => {
  const slot = { materialIndex: 0, materialName: 'Body', channel: 'albedo', pictureId: 'p1' };
  const pictures = [picture('p1'), picture('p2', { channel: 'normal' })];

  it('textures R17 keeps valid slots', () => {
    expect(readSlots([slot, { ...slot, materialIndex: 1, materialName: 'Visor' }], pictures)).toHaveLength(2);
  });

  it('textures R17 ignores a slot with a bad field, an unknown picture, a channel that differs from the picture, or a repeated slot', () => {
    const read = readSlots(
      [
        { ...slot, materialIndex: -1 },
        { ...slot, materialName: 7 },
        { ...slot, pictureId: 'nope' },
        { ...slot, channel: 'normal' }, // p1 is an albedo picture
        slot,
        { ...slot, pictureId: 'p1' }, // the same slot twice: the first wins
        'text',
        null,
      ],
      pictures,
    );
    expect(read).toEqual([slot]);
  });

  it('textures R17 a missing or wrong list reads as no slots', () => {
    expect(readSlots(undefined, pictures)).toEqual([]);
    expect(readSlots({}, pictures)).toEqual([]);
  });
});

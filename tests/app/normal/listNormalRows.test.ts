import { describe, expect, it } from 'vitest';
import { listNormalRows } from '../../../src/app/normal/listNormalRows';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';

const generated = (id: string, createdAt: string, overrides: Partial<PictureRecord> = {}): PictureRecord => ({
  id, channel: 'normal', blobKey: `pictures/${id}.png`, width: 1024, height: 1024, createdAt,
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'm' }, ...overrides,
});
const slot = (pictureId: string, materialIndex = 0): SlotRecord => ({ materialIndex, materialName: 'Body', channel: 'normal', pictureId });

describe('listNormalRows', () => {
  it('normal-reauthor R1 lists only generated normal pictures: an albedo, a bake, a masks rough/metal picture and a non-generate normal are left out', () => {
    const pictures: PictureRecord[] = [
      generated('n1', '2026-11-24T10:00:00.000Z'),
      { id: 'a1', channel: 'albedo', blobKey: 'pictures/a1.png', width: 8, height: 8, createdAt: '2026-11-24T11:00:00.000Z', origin: { kind: 'bake', setId: 's' } },
      { id: 'r1', channel: 'rough', blobKey: 'pictures/r1.png', width: 8, height: 8, createdAt: '2026-11-24T11:00:00.000Z', origin: { kind: 'masks', setId: 's' } },
      { id: 'n2', channel: 'normal', blobKey: 'pictures/n2.png', width: 8, height: 8, createdAt: '2026-11-24T11:00:00.000Z', origin: { kind: 'bake', setId: 's' } },
    ];
    expect(listNormalRows(pictures, []).map((row) => row.pictureId)).toEqual(['n1']);
  });

  it('normal-reauthor R1 an empty project has no rows', () => {
    expect(listNormalRows([], [])).toEqual([]);
  });

  it('normal-reauthor R1 rows come newest first, and equal times by picture id', () => {
    const rows = listNormalRows([
      generated('b', '2026-11-24T10:00:00.000Z'), generated('c', '2026-11-24T12:00:00.000Z'), generated('a', '2026-11-24T10:00:00.000Z'),
    ], []);
    expect(rows.map((row) => row.pictureId)).toEqual(['c', 'a', 'b']);
  });

  it('normal-reauthor R1 a row is "in use" when a slot shows its picture, else not; one slot or many make no difference', () => {
    const pictures = [generated('n1', '2026-11-24T10:00:00.000Z'), generated('n2', '2026-11-24T11:00:00.000Z'), generated('n3', '2026-11-24T12:00:00.000Z')];
    const rows = listNormalRows(pictures, [slot('n1', 0), slot('n1', 1), slot('n3', 2)]);
    expect(rows).toEqual([
      { pictureId: 'n3', createdAt: '2026-11-24T12:00:00.000Z', inUse: true },
      { pictureId: 'n2', createdAt: '2026-11-24T11:00:00.000Z', inUse: false },
      { pictureId: 'n1', createdAt: '2026-11-24T10:00:00.000Z', inUse: true },
    ]);
  });

  it('normal-reauthor R1 a slot of another channel naming the id does not count, and the input lists are not changed', () => {
    const pictures = [generated('n1', '2026-11-24T10:00:00.000Z'), generated('n0', '2026-11-24T09:00:00.000Z')];
    const before = pictures.map((picture) => picture.id);
    expect(listNormalRows(pictures, [{ ...slot('n1'), channel: 'albedo' }])[0]!.inUse).toBe(false);
    expect(pictures.map((picture) => picture.id)).toEqual(before);
  });
});

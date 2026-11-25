import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';

/** One row of the Projections tab: a generated normal picture (normal-reauthor R1). */
export interface NormalRow {
  pictureId: string;
  createdAt: string;
  inUse: boolean; // a slot shows it
}

/** R1: only normal pictures made by the generate step, newest first (equal times: by picture id). A recipe makes no difference to a row. */
export function listNormalRows(pictures: readonly PictureRecord[], slots: readonly SlotRecord[]): NormalRow[] {
  const shown = new Set(slots.filter((slot) => slot.channel === 'normal').map((slot) => slot.pictureId));
  return pictures
    .filter((picture) => picture.channel === 'normal' && picture.origin.kind === 'generate')
    .map((picture): NormalRow => ({ pictureId: picture.id, createdAt: picture.createdAt, inUse: shown.has(picture.id) }))
    .sort((a, b) => (a.createdAt === b.createdAt ? (a.pictureId < b.pictureId ? -1 : 1) : a.createdAt < b.createdAt ? 1 : -1));
}

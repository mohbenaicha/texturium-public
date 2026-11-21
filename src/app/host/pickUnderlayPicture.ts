import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';

/**
 * mask-mode R9: the albedo picture in force on every material of the model, shown under a mask set. It exists only when every material has an albedo
 * override and they all name the same picture, and that picture is still in the project; otherwise null (the opacity control is then disabled).
 */
export function pickUnderlayPicture(project: { pictures: readonly PictureRecord[]; slots: readonly SlotRecord[] }, materials: readonly { index: number }[]): PictureRecord | null {
  if (materials.length === 0) return null;
  const albedo = project.slots.filter((slot) => slot.channel === 'albedo');
  const ids = new Set(albedo.map((slot) => slot.pictureId));
  if (ids.size !== 1) return null;
  const covered = new Set(albedo.map((slot) => slot.materialIndex));
  if (!materials.every((material) => covered.has(material.index))) return null;
  const [id] = ids;
  return project.pictures.find((picture) => picture.id === id) ?? null;
}

import type { PictureChannel, PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../../viewport';

export const SLOT_CHANNELS: readonly PictureChannel[] = ['albedo', 'normal', 'rough', 'metal'];

export type ActiveEntry =
  | { channel: PictureChannel; source: 'original'; original: ModelTextureRecord }
  | { channel: PictureChannel; source: 'generated'; picture: PictureRecord };

export interface ActiveGroup {
  materialIndex: number;
  materialName: string;
  entries: ActiveEntry[]; // in the order albedo, normal, rough, metal
}

interface ProjectPictures {
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
}

/** Whether Apply would change nothing: the picture already shows in every slot it would set. */
export type ApplyTarget = { kind: 'generated'; picture: PictureRecord } | { kind: 'original'; materialIndex: number; channel: PictureChannel };

/** The slots that count: the model has that material under that name, and the picture exists (textures R17). */
export function validSlots(project: ProjectPictures, materials: readonly ModelMaterialRecord[]): SlotRecord[] {
  const pictureIds = new Set(project.pictures.map((picture) => picture.id));
  return project.slots.filter((slot) => materials[slot.materialIndex]?.name === slot.materialName && pictureIds.has(slot.pictureId));
}

const newestFirst = (pictures: readonly PictureRecord[]): PictureRecord[] =>
  pictures
    .map((picture, position) => ({ picture, position }))
    .sort((a, b) => b.picture.createdAt.localeCompare(a.picture.createdAt) || b.position - a.position)
    .map((entry) => entry.picture);

/**
 * Textures R2, R3: what the Active section lists (per material, the pictures in force) and what Previously generated lists
 * (the pictures no slot shows, newest first). Pure; "previous" is never stored.
 */
export function describePictures(project: ProjectPictures, originals: readonly ModelTextureRecord[], materials: readonly ModelMaterialRecord[]): { active: ActiveGroup[]; previous: PictureRecord[] } {
  const slots = validSlots(project, materials);
  const byId = new Map(project.pictures.map((picture) => [picture.id, picture]));
  const overrides = new Map(slots.map((slot) => [`${slot.materialIndex}:${slot.channel}`, byId.get(slot.pictureId)!]));
  const active: ActiveGroup[] = [];
  for (const material of materials) {
    const entries: ActiveEntry[] = [];
    for (const channel of SLOT_CHANNELS) {
      const override = overrides.get(`${material.index}:${channel}`);
      const original = originals.find((candidate) => candidate.materialIndex === material.index && candidate.channel === channel);
      if (override) entries.push({ channel, source: 'generated', picture: override });
      else if (original) entries.push({ channel, source: 'original', original });
    }
    if (entries.length > 0) active.push({ materialIndex: material.index, materialName: material.name, entries });
  }
  const shown = new Set(slots.map((slot) => slot.pictureId));
  return { active, previous: newestFirst(project.pictures.filter((picture) => !shown.has(picture.id))) };
}

export function isAppliedEverywhere(target: ApplyTarget, slots: readonly SlotRecord[], materials: readonly ModelMaterialRecord[]): boolean {
  if (target.kind === 'original') return !slots.some((slot) => slot.materialIndex === target.materialIndex && slot.channel === target.channel);
  const { picture } = target;
  return materials.every((material) => slots.some((slot) => slot.materialIndex === material.index && slot.channel === picture.channel && slot.pictureId === picture.id));
}

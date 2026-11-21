import type { PictureTarget } from '../../projects/ProjectStore';
import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';

interface ProjectPictures {
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
}

// normal-map R2: per material, the id of the albedo picture in force, or null when the model file's own texture shows (or the slot is stale).
export function listAlbedoPictureIds(project: ProjectPictures, materials: readonly PictureTarget[]): (string | null)[] {
  const pictureIds = new Set(project.pictures.map((picture) => picture.id));
  return materials.map((material) => {
    const slot = project.slots.find((candidate) => candidate.channel === 'albedo' && candidate.materialIndex === material.materialIndex && candidate.materialName === material.materialName);
    return slot !== undefined && pictureIds.has(slot.pictureId) ? slot.pictureId : null;
  });
}

// normal-map words: the one generated albedo picture that every material shows; null when there is none.
export function findSourceAlbedo(project: ProjectPictures, materials: readonly PictureTarget[]): PictureRecord | null {
  const ids = listAlbedoPictureIds(project, materials);
  const first = ids[0];
  if (first === undefined || first === null || !ids.every((id) => id === first)) return null;
  return project.pictures.find((picture) => picture.id === first) ?? null;
}

// A model's material as the picture operations name it (the material list captured when the model was loaded).
export const toPictureTargets = (materials: readonly { index: number; name: string }[]): PictureTarget[] => materials.map((material) => ({ materialIndex: material.index, materialName: material.name }));

// normal-map R2: what the Generate panel needs to know about the source albedo: the picture in force per material, and whether the one source picture is square (null: there is none).
export function describeAlbedoScene(project: ProjectPictures, materials: readonly PictureTarget[]): { ids: (string | null)[]; square: boolean | null } {
  const source = findSourceAlbedo(project, materials);
  return { ids: listAlbedoPictureIds(project, materials), square: source === null ? null : source.width === source.height };
}

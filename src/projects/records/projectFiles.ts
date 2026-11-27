import { NORMALS_PREFIX } from './normalRecipeRecord';
import { MASKS_PREFIX } from './projectMasksRecord';
import type { ProjectRecord } from './projectRecords';

const PICTURES_PREFIX = 'pictures/';

/** The project without some of its records, and the files only those records named. */
export interface DroppedFiles {
  project: ProjectRecord;
  removedKeys: string[];
}

/** One kind of record that owns files in a folder of its own. */
export interface ProjectFileOwner {
  /** The folder the sweep looks in. */
  prefix: string;
  /** The files the records name: the export keeps these and the sweep spares them. */
  listKeys(project: ProjectRecord): string[];
  /** Present when a new UV layout makes the records meaningless. */
  dropForNewUvs?(project: ProjectRecord): DroppedFiles;
  /** Present when deleting a picture takes records with it. */
  dropForPicture?(project: ProjectRecord, pictureId: string): DroppedFiles;
}

const pictureFiles: ProjectFileOwner = {
  prefix: PICTURES_PREFIX,
  listKeys: (project) => project.pictures.map((picture) => picture.blobKey),
  // The slots go with the picture: they have no file, but must not point at a picture that is gone.
  dropForPicture(project, pictureId) {
    const picture = project.pictures.find((candidate) => candidate.id === pictureId);
    return {
      project: { ...project, pictures: project.pictures.filter((candidate) => candidate.id !== pictureId), slots: project.slots.filter((slot) => slot.pictureId !== pictureId) },
      removedKeys: picture === undefined ? [] : [picture.blobKey],
    };
  },
};

// A picture delete leaves the masks record alone, so there is no `dropForPicture`.
const maskFiles: ProjectFileOwner = {
  prefix: MASKS_PREFIX,
  listKeys: (project) => (project.masks === undefined ? [] : [project.masks.labelsBlobKey]),
  // mask-mode R26: new UVs make the masks record meaningless
  dropForNewUvs(project) {
    const { masks, ...rest } = project;
    return { project: rest, removedKeys: masks === undefined ? [] : [masks.labelsBlobKey] };
  },
};

const normalBaseFiles: ProjectFileOwner = {
  prefix: NORMALS_PREFIX,
  listKeys: (project) => (project.normalRecipes ?? []).map((recipe) => recipe.baseBlobKey),
  // normal-reauthor R18: the seams belong to the old layout
  dropForNewUvs(project) {
    const { normalRecipes, ...rest } = project;
    return { project: rest, removedKeys: (normalRecipes ?? []).map((recipe) => recipe.baseBlobKey) };
  },
  // The list is dropped when it becomes empty (the record reader treats a missing list as none). Only the first matching recipe's base is named.
  dropForPicture(project, pictureId) {
    if (project.normalRecipes === undefined) return { project, removedKeys: [] };
    const { normalRecipes, ...rest } = project;
    const remaining = normalRecipes.filter((recipe) => recipe.pictureId !== pictureId);
    const baseKey = normalRecipes.find((recipe) => recipe.pictureId === pictureId)?.baseBlobKey;
    return {
      project: remaining.length === 0 ? rest : { ...rest, normalRecipes: remaining },
      removedKeys: baseKey === undefined ? [] : [baseKey],
    };
  },
};

/** Which files each record type owns. The order is the order of the zip entries, the sweep and the deletes. */
export const PROJECT_FILE_OWNERS: readonly ProjectFileOwner[] = [pictureFiles, maskFiles, normalBaseFiles];

/** Applies one kind of drop for every owner that has it, in table order, each to what the one before it left. */
export function dropOwnedFiles(project: ProjectRecord, dropOf: (owner: ProjectFileOwner, current: ProjectRecord) => DroppedFiles | undefined): DroppedFiles {
  let current = project;
  const removedKeys: string[] = [];
  for (const owner of PROJECT_FILE_OWNERS) {
    const dropped = dropOf(owner, current);
    if (dropped === undefined) continue;
    current = dropped.project;
    removedKeys.push(...dropped.removedKeys);
  }
  return { project: current, removedKeys };
}

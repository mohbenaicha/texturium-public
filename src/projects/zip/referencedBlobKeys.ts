import type { ProjectRecord } from '../records/projectRecords';
import type { SavedSetRecord } from '../records/savedSetRecord';

/** Every file the projection records point to, each once: the model, pictures, reference images, and each set's images. Kept apart from the zip format so the shared zip code does not reach the projection records (materialgen-prep R67). */
export function referencedBlobKeys(project: ProjectRecord, sets: readonly SavedSetRecord[]): string[] {
  const keys = new Set<string>([project.modelBlobKey]);
  if (project.originalModelBlobKey !== undefined) keys.add(project.originalModelBlobKey);
  for (const picture of project.pictures) keys.add(picture.blobKey);
  if (project.masks !== undefined) keys.add(project.masks.labelsBlobKey);
  for (const recipe of project.normalRecipes ?? []) keys.add(recipe.baseBlobKey);
  for (const reference of project.generate.referenceImages) {
    keys.add(reference.blobKey);
    if (reference.originalBlobKey !== undefined) keys.add(reference.originalBlobKey);
  }
  for (const set of sets) for (const image of set.images) keys.add(image.blobKey);
  return [...keys];
}

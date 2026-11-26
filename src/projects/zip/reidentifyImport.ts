import type { ProjectRecord } from '../records/projectRecords';
import type { SavedSetRecord } from '../records/savedSetRecord';
import type { SetTile } from './brushTilesFile';

export interface ImportedParts {
  project: ProjectRecord;
  sets: SavedSetRecord[];
  tiles: SetTile[];
}

interface ImportIdentities {
  projectId: string;
  setIds: ReadonlyMap<string, string>; // the id in the zip -> the id to store it under
}

const setPrefix = (setId: string): string => `sets/${setId}/`;

/**
 * Puts an imported project under the ids chosen for it: the project's own id and its sets' ids, in the records, the tiles and the file paths
 * (a set's files live under `sets/<setId>/`). Returns the changed records and the path mapper to use when storing the files.
 */
export function reidentifyImport(parts: ImportedParts, ids: ImportIdentities): { parts: ImportedParts; mapKey(key: string): string } {
  const newSetId = (setId: string): string => ids.setIds.get(setId) ?? setId;
  const mapKey = (key: string): string => {
    for (const [oldId, newId] of ids.setIds) {
      if (key.startsWith(setPrefix(oldId))) return setPrefix(newId) + key.slice(setPrefix(oldId).length);
    }
    return key;
  };
  const project: ProjectRecord = {
    ...parts.project,
    id: ids.projectId,
    modelBlobKey: mapKey(parts.project.modelBlobKey),
    generate: { ...parts.project.generate, referenceImages: parts.project.generate.referenceImages.map((reference) => ({ ...reference, blobKey: mapKey(reference.blobKey), ...(reference.originalBlobKey === undefined ? {} : { originalBlobKey: mapKey(reference.originalBlobKey) }) })) },
    setIds: parts.project.setIds.map(newSetId),
    pictures: parts.project.pictures.map((picture) => ({ ...picture, blobKey: mapKey(picture.blobKey), origin: picture.origin.kind === 'generate' ? picture.origin : { ...picture.origin, setId: newSetId(picture.origin.setId) } })),
  };
  if (parts.project.activeSetId !== undefined) project.activeSetId = newSetId(parts.project.activeSetId);
  if (parts.project.masks !== undefined) project.masks = { ...parts.project.masks, setId: newSetId(parts.project.masks.setId) }; // the labels file keeps its key: it is not under a set's folder
  if (parts.project.originalModelBlobKey !== undefined) project.originalModelBlobKey = mapKey(parts.project.originalModelBlobKey);
  const sets = parts.sets.map((set): SavedSetRecord => ({ ...set, id: newSetId(set.id), projectId: ids.projectId, images: set.images.map((image) => ({ ...image, blobKey: mapKey(image.blobKey) })) }));
  return { parts: { project, sets, tiles: parts.tiles.map((tile) => ({ ...tile, setId: newSetId(tile.setId) })) }, mapKey };
}

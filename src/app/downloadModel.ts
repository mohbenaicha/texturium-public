import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import { exportModelWithPictures, type ModelMaterialRecord } from '../viewport';
import { saveBlobAsFile } from './saveBlobAsFile';
import { validSlots } from './textures/describePictures';

interface ModelDownloadRequest {
  store: Pick<ProjectStore, 'readBlob'>;
  project: Pick<ProjectRecord, 'id' | 'name' | 'modelBlobKey' | 'pictures' | 'slots'>;
  materials: readonly ModelMaterialRecord[];
  exportModel?: typeof exportModelWithPictures;
  save?: (blob: Blob, fileName: string) => void;
}

type ModelDownloadOutcome = { ok: true } | { ok: false; message: string };

const failure = (message: string): ModelDownloadOutcome => ({ ok: false, message });
const fileNameOf = (projectName: string): string => `${projectName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'model'}.glb`;

/**
 * Textures R15: saves the project's model as `<project name>.glb` with the pictures in force laid over it (never the ones in Previously generated).
 * A picture used by several materials is read once and passed as one blob, so the file holds it once. Reads and writes nothing in the project.
 */
export async function downloadModel({ store, project, materials, exportModel = exportModelWithPictures, save = saveBlobAsFile }: ModelDownloadRequest): Promise<ModelDownloadOutcome> {
  try {
    const modelFile = await store.readBlob(project.id, project.modelBlobKey);
    if (modelFile === null) return failure('The model file for this project is missing.');
    const inForce = validSlots(project, materials);
    const files = new Map<string, Blob>();
    for (const pictureId of new Set(inForce.map((slot) => slot.pictureId))) {
      const blobKey = project.pictures.find((picture) => picture.id === pictureId)!.blobKey; // validSlots kept only slots whose picture exists
      const blob = await store.readBlob(project.id, blobKey);
      if (blob === null) return failure('A picture of the model could not be read, so the model was not downloaded.');
      files.set(pictureId, blob);
    }
    const exported = await exportModel(await modelFile.arrayBuffer(), inForce.map((slot) => ({ materialIndex: slot.materialIndex, channel: slot.channel, blob: files.get(slot.pictureId)! })));
    if (!exported.ok) return failure(exported.error.message);
    save(exported.value, fileNameOf(project.name));
    return { ok: true };
  } catch {
    return failure('The model could not be downloaded.');
  }
}

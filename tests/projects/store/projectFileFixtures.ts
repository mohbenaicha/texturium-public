// A project with one or more files of every kind, for the tests of what a sweep, a picture delete and a model replace remove.
import type { GeneratedPictureInput } from '../../../src/projects/ProjectStore';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';
import { bytes, createTestStore, sampleNewProject, sampleNewSet } from './storeFixtures';
import { masksRecordFor } from './storedFormatScript';

export const NEW_MESH = { id: 'mesh-2', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'generated' as const };

const normal: GeneratedPictureInput = { channel: 'normal', width: 8, height: 8, origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' } };
const rough: GeneratedPictureInput = { channel: 'rough', width: 8, height: 8, origin: { kind: 'masks', setId: 'set-1' } };
const params = { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 };

export async function storeWithOwnedFiles() {
  const test = await createTestStore();
  const { store, blobs } = test;
  const references = [{ id: 'r1', blobKey: 'references/r1', name: 'r.png', width: 8, height: 8, originalBlobKey: 'reference-originals/r1', originalWidth: 8, originalHeight: 8 }];
  await store.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, referenceImages: references } }));
  const projectId = 'id-1';
  for (const key of ['references/r1', 'reference-originals/r1', 'sets/set-1/images/0', 'model-edit-1.glb']) await store.writeBlob(projectId, key, bytes(1));
  await store.saveSet(projectId, sampleNewSet('set-1'));
  const saved = [await store.saveGeneratedPicture(projectId, bytes(2), normal), await store.saveGeneratedPicture(projectId, bytes(3), normal), await store.saveGeneratedPicture(projectId, bytes(4), rough)];
  const [first, second, owned] = saved.map((result) => {
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  });
  for (const picture of [first!, second!]) await store.attachNormalRecipe(projectId, { pictureId: picture.id, base: bytes(5), baseKind: 'normal', params });
  await store.saveMasks(projectId, masksRecordFor('labels-1', { roughPictureId: owned!.id }), bytes(6));
  await store.replaceProjectModel(projectId, { modelBlobKey: 'model-edit-1.glb', mesh: NEW_MESH, slots: 'keep', originalModelBlobKey: 'model.glb' });
  await store.applyPicture(projectId, first!.id, [{ materialIndex: 0, materialName: 'Body' }]);

  const record = async (): Promise<ProjectRecord> => {
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) throw new Error(loaded.error.message);
    return loaded.value;
  };
  const recipes = (await record()).normalRecipes!;
  return {
    ...test,
    projectId,
    record,
    files: () => blobs.list(projectId),
    first: first!,
    second: second!,
    owned: owned!,
    labelsKey: 'masks/labels-1.png',
    firstBaseKey: recipes[0]!.baseBlobKey,
    secondBaseKey: recipes[1]!.baseBlobKey,
  };
}

/** The keys of `before` without those named. */
export const without = (before: readonly string[], ...removed: string[]): string[] => before.filter((key) => !removed.includes(key));

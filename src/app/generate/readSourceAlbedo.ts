import type { RunError } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import { runErrorFromStore } from '../generateRunErrors';
import { readAlbedoInForce, type AlbedoReaders, type SourceMaterial } from './readAlbedoInForce';

const NO_SOURCE = 'Bake or apply one albedo to the whole model first.';

export type SourceOutcome = { ok: true; value: { id: string | null; blob: Blob } } | { ok: false; error: RunError }; // id null: the model's own albedo

const failure = (error: RunError): SourceOutcome => ({ ok: false, error });

// mask-generation R4: the one albedo picture that is in force on every material is what the atlas is drawn from and what is shown under the masks.
export async function readSourceAlbedo(inputs: { projectId: string; materials: SourceMaterial[] }, deps: { readModelAlbedo?: AlbedoReaders['readModelAlbedo']; store: Pick<ProjectStore, 'loadProject' | 'readBlob'> }): Promise<SourceOutcome> {
  const loaded = await deps.store.loadProject(inputs.projectId);
  if (!loaded.ok) return failure(runErrorFromStore(loaded.error));
  const read = await readAlbedoInForce(loaded.value, inputs.materials, { readPictureBlob: (blobKey) => deps.store.readBlob(inputs.projectId, blobKey), ...(deps.readModelAlbedo === undefined ? {} : { readModelAlbedo: deps.readModelAlbedo }) });
  if (!read.ok) return read.reason === 'none' ? failure({ category: 'validation', retryable: false, message: NO_SOURCE }) : failure({ category: 'storage-failed', retryable: false, message: 'The albedo picture could not be read.' });
  return { ok: true, value: { id: read.value.id, blob: read.value.blob } };
}

import type { RunError } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { AlbedoReaders, SourceMaterial } from './readAlbedoInForce';
import { readSourceAlbedo } from './readSourceAlbedo';

export type MaskAlbedoOutcome = { ok: true; value: ImageBitmap } | { ok: false; error: RunError };

/**
 * mask-generation R4, R23: the one albedo picture in force on every material, read from the project and decoded, for the pictures drawn from it outside a run
 * (the Preview atlas eye and the setup overlay's snapshots). The caller closes the bitmap.
 */
export async function loadMaskAlbedo(inputs: { projectId: string; materials: SourceMaterial[] }, deps: { readModelAlbedo?: AlbedoReaders['readModelAlbedo']; store: Pick<ProjectStore, 'loadProject' | 'readBlob'>; decodeImage: (blob: Blob) => Promise<ImageBitmap> }): Promise<MaskAlbedoOutcome> {
  const source = await readSourceAlbedo(inputs, deps);
  if (!source.ok) return source;
  try {
    return { ok: true, value: await deps.decodeImage(source.value.blob) };
  } catch (problem) {
    return { ok: false, error: { category: 'engine', retryable: false, message: 'The albedo picture could not be read.', details: problem instanceof Error ? problem.message : String(problem) } };
  }
}

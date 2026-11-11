import type { ExportOutcome } from '../projects/ProjectStore';
import type { StoreResult } from '../projects/storeError';
import { exportProjectZip, type ExportSource } from '../projects/zip/exportProjectZip';
import { saveZipFile, zipFileName, type DownloadEnvironment } from '../shell';

export type { DownloadEnvironment };

/**
 * Exports the project as a zip the user keeps: streamed to a file they pick where the browser has a save picker, else collected and downloaded as a link.
 * Cancelling the picker is not a failure.
 */
export function downloadProjectZip(source: ExportSource, project: { id: string; name: string }, environment?: DownloadEnvironment): Promise<StoreResult<ExportOutcome>> {
  return saveZipFile(zipFileName(project.name, 'texturelab.zip'), 'Texturium project', (sink) => exportProjectZip(source, project.id, sink), { omittedPictures: 0 }, environment);
}

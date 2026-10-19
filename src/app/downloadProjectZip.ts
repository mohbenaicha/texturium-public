import { storeFailure, type StoreResult } from '../projects/storeError';
import { exportProjectZip, type ExportSource } from '../projects/zip/exportProjectZip';

export interface SaveFileHandle {
  createWritable(): Promise<WritableStream<Uint8Array>>;
}

export interface DownloadEnvironment {
  showSaveFilePicker?: (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SaveFileHandle>;
  saveBlob(blob: Blob, fileName: string): void; // used when there is no file picker
}

const ZIP_TYPES = [{ description: 'Texture Lab project', accept: { 'application/zip': ['.zip'] } }];

function zipFileName(projectName: string): string {
  const safe = projectName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return `${safe === '' ? 'project' : safe}.texturelab.zip`;
}

function saveBlobAsDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function browserEnvironment(): DownloadEnvironment {
  const picker = (window as unknown as { showSaveFilePicker?: DownloadEnvironment['showSaveFilePicker'] }).showSaveFilePicker;
  return picker === undefined ? { saveBlob: saveBlobAsDownload } : { showSaveFilePicker: picker.bind(window), saveBlob: saveBlobAsDownload };
}

const isCancel = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

/**
 * Exports the project as a zip the user keeps: streamed to a file they pick where the browser has a save picker, else collected and downloaded as a link.
 * Cancelling the picker is not a failure.
 */
export async function downloadProjectZip(source: ExportSource, project: { id: string; name: string }, environment: DownloadEnvironment = browserEnvironment()): Promise<StoreResult<void>> {
  const suggestedName = zipFileName(project.name);
  if (environment.showSaveFilePicker !== undefined) {
    let sink: WritableStream<Uint8Array>;
    try {
      sink = await (await environment.showSaveFilePicker({ suggestedName, types: ZIP_TYPES })).createWritable();
    } catch (error) {
      return isCancel(error) ? { ok: true, value: undefined } : storeFailure('aborted', 'The file could not be created.');
    }
    return exportProjectZip(source, project.id, sink);
  }
  const chunks: Uint8Array[] = [];
  const collected = await exportProjectZip(source, project.id, new WritableStream<Uint8Array>({ write: (chunk) => void chunks.push(chunk.slice()) }));
  if (!collected.ok) return collected;
  environment.saveBlob(new Blob(chunks as BlobPart[], { type: 'application/zip' }), suggestedName);
  return collected;
}

import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ProjectImportState } from '../projects/ui/ImportProjectButton';
import { importProjectZip, type ImportTarget } from '../projects/zip/importProjectZip';
import { useProjectZipImport } from '../shell';

/** Projects R12: the projection app's zip import over the shell's one-at-a-time import state. */
export function useProjectImport(store: ImportTarget, onImported?: (project: ProjectRecord) => void, importZip: typeof importProjectZip = importProjectZip): ProjectImportState {
  return useProjectZipImport((zip, onProgress) => importZip(store, zip, onProgress), onImported);
}

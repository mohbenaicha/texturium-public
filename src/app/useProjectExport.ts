import { useCallback } from 'react';
import type { ExportOutcome } from '../projects/ProjectStore';
import type { ExportSource } from '../projects/zip/exportProjectZip';
import { exportEnvironments, useDesktopPickers, useProjectZipExport, type ProjectZipExport } from '../shell';
import { downloadProjectZip } from './downloadProjectZip';

/** Textures R17: the export went through without pictures whose files were missing, and says so. */
export const describeOmittedPictures =(outcome: ExportOutcome): string | null =>
  outcome.omittedPictures === 0
    ? null
    : outcome.omittedPictures === 1
      ? '1 picture was left out of the zip because its file is missing.'
      : `${outcome.omittedPictures} pictures were left out of the zip because their files are missing.`;

/** Exports the open project as a zip the user keeps; the shell's one-at-a-time export over the projection zip. */
export function useProjectExport(source: ExportSource, project: { id: string; name: string } | null, download: typeof downloadProjectZip = downloadProjectZip): ProjectZipExport {
  const pickers = useDesktopPickers();
  const save = useCallback(() => {
    const target = { id: project?.id ?? '', name: project?.name ?? '' };
    const { download: environment } = exportEnvironments(pickers);
    return environment === undefined ? download(source, target) : download(source, target, environment); // the desktop's native Save dialog when there is one (storage-backends R13)
  }, [download, source, project, pickers]);
  return useProjectZipExport(project === null ? null : save, describeOmittedPictures);
}

import { useCallback } from 'react';
import type { ExportOutcome } from '../projects/ProjectStore';
import type { ExportSource } from '../projects/zip/exportProjectZip';
import { useProjectZipExport, type ProjectZipExport } from '../shell';
import { downloadProjectZip } from './downloadProjectZip';

/** Textures R17: the export went through without pictures whose files were missing, and says so. */
const describeOmittedPictures = (outcome: ExportOutcome): string | null =>
  outcome.omittedPictures === 0
    ? null
    : outcome.omittedPictures === 1
      ? '1 picture was left out of the zip because its file is missing.'
      : `${outcome.omittedPictures} pictures were left out of the zip because their files are missing.`;

/** Exports the open project as a zip the user keeps; the shell's one-at-a-time export over the projection zip. */
export function useProjectExport(source: ExportSource, project: { id: string; name: string } | null, download: typeof downloadProjectZip = downloadProjectZip): ProjectZipExport {
  const save = useCallback(() => download(source, { id: project?.id ?? '', name: project?.name ?? '' }), [download, source, project]);
  return useProjectZipExport(project === null ? null : save, describeOmittedPictures);
}

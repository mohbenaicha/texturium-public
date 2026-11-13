import type { ExportOutcome } from '../projects/ProjectStore';
import type { ProjectListExporter } from '../projects';
import { exportProjectZip, type ExportSource } from '../projects/zip/exportProjectZip';
import { createZipListExporter, type ExportEnvironments } from '../shell';
import { describeOmittedPictures } from './useProjectExport';

const NOTHING_OMITTED: ExportOutcome = { omittedPictures: 0 };

/** App/projects R16, R17: the project list's Export and Export selected over the projection zip (`<name>.texturelab.zip`). */
export const createProjectListExporter = (source: ExportSource, environments: ExportEnvironments = {}): ProjectListExporter =>
  createZipListExporter<ExportOutcome>(
    {
      extension: 'texturelab.zip',
      description: 'Texturium project',
      write: (project, sink) => exportProjectZip(source, project.id, sink),
      whenCancelled: NOTHING_OMITTED,
      describe: describeOmittedPictures,
    },
    environments,
  );

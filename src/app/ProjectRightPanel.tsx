import { GeneratePanel } from '../generation';
import { QuotaWarning } from '../projects/ui/QuotaWarning';
import type { useGenerateWiring } from './host/useGenerateWiring';
import { ReadOnlyBanner } from './ReadOnlyBanner';
import { RightPanel } from './RightPanel';
import type { useProjectExport } from './useProjectExport';
import type { useStorageWarning } from './useStorageWarning';

interface ProjectRightPanelProps {
  readOnly: boolean; // another tab holds the project
  generate: ReturnType<typeof useGenerateWiring>;
  storage: ReturnType<typeof useStorageWarning>;
  hasProject: boolean;
  projectExport: ReturnType<typeof useProjectExport>;
  exportDisabledReason: string | null;
  modelError: string | null;
  modeError: string | null;
}

// The right column of an open project: the read-only banner, the Generate panel, the storage warning with Export project, and the messages that have nowhere else to go.
export function ProjectRightPanel({ readOnly, generate, storage, hasProject, projectExport, exportDisabledReason, modelError, modeError }: ProjectRightPanelProps): React.JSX.Element {
  const showsStorageWarning = storage.warn && hasProject;
  return (
    <RightPanel>
      {readOnly && <ReadOnlyBanner />}
      {generate.ready && <GeneratePanel {...generate.panel} />}
      {showsStorageWarning && (
        <QuotaWarning estimate={storage.estimate} full={storage.full} onExport={() => void projectExport.start()} exporting={projectExport.exporting} error={projectExport.error} exportDisabledReason={exportDisabledReason} />
      )}
      {!showsStorageWarning && projectExport.error !== null && <p role="alert">{projectExport.error}</p>}
      {generate.settingsFailure !== null && <p role="alert">{generate.settingsFailure}</p>}
      {modelError !== null && <p role="alert">{modelError}</p>}
      {modeError !== null && <p role="alert">{modeError}</p>}
    </RightPanel>
  );
}

import { GeneratePanel, type UpscaleChoice } from '../generation';
import type { TextureSize } from '../textureSize/textureSize';
import { QuotaWarning } from '../projects/ui/QuotaWarning';
import type { useGenerateWiring } from './host/useGenerateWiring';
import { ReadOnlyBanner, RightPanel, useIsDesktopApp } from '../shell';
import type { useProjectExport } from './useProjectExport';
import type { useStorageWarning } from '../shell';

interface ProjectRightPanelProps {
  projectId: string; // the Generate panel's run log is this project's
  readOnly: boolean; // another tab holds the project
  generate: ReturnType<typeof useGenerateWiring>;
  onSetUpCustom?: () => void; // custom R1: opens the setup overlay; absent while the engine model is not ready
  onUpscaleChange: (choice: UpscaleChoice) => void; // upscale R4: the app asks for the model files when 2x is chosen
  uvNotice?: string; // the Generate UV dialog's note: the model has hidden parts (mesh edit R32)
  setupLocked: boolean; // the setup overlay is open (custom R30): only Additional settings can be used
  storage: ReturnType<typeof useStorageWarning>;
  hasProject: boolean;
  textureSizePx?: TextureSize; // the project's texture size (projects R18)
  projectExport: ReturnType<typeof useProjectExport>;
  exportDisabledReason: string | null;
  modelError: string | null;
  modeError: string | null;
  downloadError: string | null; // why Download model failed (textures R16)
}

// The right column of an open project: the read-only banner, the Generate panel, the storage warning with Export project, and the messages that have nowhere else to go.
export function ProjectRightPanel({ projectId, readOnly, generate, onSetUpCustom, uvNotice, setupLocked, storage, hasProject, projectExport, exportDisabledReason, modelError, modeError, downloadError, textureSizePx, onUpscaleChange }: ProjectRightPanelProps): React.JSX.Element {
  const showsStorageWarning = storage.warn && hasProject;
  const onDisk = useIsDesktopApp();
  return (
    <RightPanel>
      <div className="right-panel__notes" inert={setupLocked}>{readOnly && <ReadOnlyBanner />}</div>
      {generate.ready && <GeneratePanel key={projectId} projectId={projectId} setupLocked={setupLocked} onUpscaleChange={onUpscaleChange} {...generate.panel} {...(textureSizePx === undefined ? {} : { textureSizePx })} {...(uvNotice === undefined ? {} : { uvNotice })} {...(onSetUpCustom === undefined ? {} : { onSetUpCustom })} />}
      <div className="right-panel__notes" inert={setupLocked}>
        {showsStorageWarning && (
          <QuotaWarning estimate={storage.estimate} full={storage.full} onExport={() => void projectExport.start()} exporting={projectExport.exporting} error={projectExport.error} exportDisabledReason={exportDisabledReason} onDisk={onDisk} />
        )}
        {!showsStorageWarning && projectExport.error !== null && <p role="alert">{projectExport.error}</p>}
        {generate.settingsFailure !== null && <p role="alert">{generate.settingsFailure}</p>}
        {modelError !== null && <p role="alert">{modelError}</p>}
        {modeError !== null && <p role="alert">{modeError}</p>}
        {downloadError !== null && <p role="alert">{downloadError}</p>}
      </div>
    </RightPanel>
  );
}

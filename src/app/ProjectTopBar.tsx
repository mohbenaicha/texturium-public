import { TopBar } from '../shell';
import { Icon, IconButton } from '../ui-kit';
import { TutorialButton } from './tutorial/TutorialButtons';

interface ProjectTopBarProps {
  projectName: string | null;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  settingsDisabledReason: string | null;
  onExportProject: () => void;
  exporting: boolean;
  exportDisabledReason: string | null;
  onDownloadModel: () => void;
  downloadingModel: boolean;
  downloadModelDisabledReason: string | null; // textures R16: why Download model cannot run now
}

// The shell's top bar with the projection app's Download model action (textures R15, R16).
export function ProjectTopBar({ onDownloadModel, downloadingModel, downloadModelDisabledReason, ...bar }: ProjectTopBarProps): React.JSX.Element {
  return (
    <TopBar
      {...bar}
      fallbackTitle="Texturium"
      extraActions={
        <>
          <IconButton
            label="Download model"
            icon={<Icon name="model-download" />}
            loading={downloadingModel}
            disabled={downloadModelDisabledReason !== null}
            {...(downloadModelDisabledReason === null ? {} : { disabledReason: downloadModelDisabledReason })}
            onClick={onDownloadModel}
          />
          <TutorialButton disabledReason={bar.settingsDisabledReason} />
        </>
      }
    />
  );
}

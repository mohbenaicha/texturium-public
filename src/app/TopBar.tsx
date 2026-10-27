import { Icon, IconButton } from '../ui-kit';
import './TopBar.css';

interface TopBarProps {
  projectName: string | null; // the open project's name; null until its record is loaded
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  settingsDisabledReason: string | null; // settings R1: why Settings cannot be opened now
  onExportProject: () => void;
  exporting: boolean;
  exportDisabledReason: string | null; // projects R13: why Export cannot run now
  onDownloadModel: () => void;
  downloadingModel: boolean;
  downloadModelDisabledReason: string | null; // textures R16: why Download model cannot run now
}

// Icon actions on the left (Projects, Export project, Download model, Settings), the open project's name in the middle (viewport-layout R4; settings R1; projects R13; textures R15).
export function TopBar({ projectName, onOpenProjects, onOpenSettings, settingsDisabledReason, onExportProject, exporting, exportDisabledReason, onDownloadModel, downloadingModel, downloadModelDisabledReason }: TopBarProps): React.JSX.Element {
  const name = projectName ?? 'Texturium';
  return (
    <header className="top-bar" data-testid="top-bar">
      <div className="top-bar__actions" data-region="actions">
        <IconButton label="Projects" icon={<Icon name="projects-list" />} onClick={onOpenProjects} />
        <IconButton label="Export project" icon={<Icon name="download" />} loading={exporting} disabled={exportDisabledReason !== null} {...(exportDisabledReason === null ? {} : { disabledReason: exportDisabledReason })} onClick={onExportProject} />
        <IconButton label="Download model" icon={<Icon name="model-download" />} loading={downloadingModel} disabled={downloadModelDisabledReason !== null} {...(downloadModelDisabledReason === null ? {} : { disabledReason: downloadModelDisabledReason })} onClick={onDownloadModel} />
        <IconButton label="Settings" icon={<Icon name="gear" />} disabled={settingsDisabledReason !== null} {...(settingsDisabledReason === null ? {} : { disabledReason: settingsDisabledReason })} onClick={onOpenSettings} />
      </div>
      <div className="top-bar__name" data-region="name" title={name}>
        {name}
      </div>
    </header>
  );
}

import { Button, SegmentedControl, type SegmentOption } from '../ui-kit';
import type { ShadingMode } from '../viewport';
import './TopBar.css';

const SHADING_OPTIONS: SegmentOption<ShadingMode>[] = [
  { value: 'lit', label: 'Shaded' },
  { value: 'albedo', label: 'Albedo' },
  { value: 'normal', label: 'Normal' },
  { value: 'rough', label: 'Rough' },
  { value: 'metal', label: 'Metal' },
];

export interface TopBarProps {
  shadingMode: ShadingMode;
  onShadingModeChange: (mode: ShadingMode) => void;
  onResetView: () => void;
  onOpenProject: () => void;
  onOpenSettings: () => void;
  settingsDisabledReason: string | null; // settings R1: why Settings cannot be opened now
  onExportProject: () => void;
  exporting: boolean;
  exportDisabledReason: string | null; // projects R13: why Export cannot run now
}

// App name on the left, the shading modes in the middle, Reset view, Export project, Open project and Settings on the right (R4; settings R1; projects R13).
export function TopBar({ shadingMode, onShadingModeChange, onResetView, onOpenProject, onOpenSettings, settingsDisabledReason, onExportProject, exporting, exportDisabledReason }: TopBarProps): React.JSX.Element {
  const reason = exportDisabledReason ?? settingsDisabledReason;
  return (
    <header className="top-bar" data-testid="top-bar">
      <div className="top-bar__name" data-region="name">
        Texture Lab
      </div>
      <div className="top-bar__shading" data-region="shading">
        <SegmentedControl label="Shading mode" options={SHADING_OPTIONS} value={shadingMode} onChange={onShadingModeChange} />
      </div>
      <div className="top-bar__actions" data-region="actions">
        {reason !== null && <span className="top-bar__reason">{reason}</span>}
        <Button onClick={onResetView}>Reset view</Button>
        <Button loading={exporting} disabled={exportDisabledReason !== null} onClick={onExportProject}>
          Export project
        </Button>
        <Button onClick={onOpenProject}>Open project</Button>
        <Button disabled={settingsDisabledReason !== null} onClick={onOpenSettings}>
          Settings
        </Button>
      </div>
    </header>
  );
}

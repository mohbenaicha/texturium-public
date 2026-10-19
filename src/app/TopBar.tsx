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
}

// App name on the left, the shading modes in the middle, Reset view and Open project on the right (R4).
export function TopBar({ shadingMode, onShadingModeChange, onResetView, onOpenProject }: TopBarProps): React.JSX.Element {
  return (
    <header className="top-bar" data-testid="top-bar">
      <div className="top-bar__name" data-region="name">
        Texture Lab
      </div>
      <div className="top-bar__shading" data-region="shading">
        <SegmentedControl label="Shading mode" options={SHADING_OPTIONS} value={shadingMode} onChange={onShadingModeChange} />
      </div>
      <div className="top-bar__actions" data-region="actions">
        <Button onClick={onResetView}>Reset view</Button>
        <Button onClick={onOpenProject}>Open project</Button>
      </div>
    </header>
  );
}

import { SegmentedControl } from '../../../ui-kit';
import type { Mode } from '../modeStore';

const OPTIONS: { value: Mode; label: string }[] = [
  { value: 'brush', label: 'Brush' },
  { value: 'layer', label: 'Layer' },
];

export interface ModeIndicatorProps {
  mode: Mode;
  onChange: (mode: Mode) => void;
  disabled?: boolean;
}

// R6: shows which blend mode is on (Tab changes it) and switches to the other one when it is clicked.
export function ModeIndicator({ mode, onChange, disabled = false }: ModeIndicatorProps): React.JSX.Element {
  return (
    <SegmentedControl
      label="Blend mode"
      options={OPTIONS}
      value={mode}
      disabled={disabled}
      onChange={(next) => {
        if (next !== mode) onChange(next);
      }}
    />
  );
}

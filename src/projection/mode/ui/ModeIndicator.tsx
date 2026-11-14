import { SegmentedControl, type SegmentOption } from '../../../ui-kit';
import type { Mode } from '../modeStore';

const OPTIONS: SegmentOption<Mode>[] = [
  { value: 'brush', label: 'Brush', hint: 'Paint the blend by hand with a round brush.' },
  { value: 'layer', label: 'Layer', hint: 'Change the blend for a whole projection view at once.' },
];

interface ModeIndicatorProps {
  mode: Mode;
  onChange: (mode: Mode) => void;
  disabled?: boolean;
}

// R6: shows which blend mode is on (Tab changes it) and switches to the other one when it is clicked.
export function ModeIndicator({ mode, onChange, disabled = false }: ModeIndicatorProps): React.JSX.Element {
  return (
    <SegmentedControl
      label="Blend mode"
      hint="How you edit the blend between projections; Tab switches it."
      options={OPTIONS}
      value={mode}
      disabled={disabled}
      onChange={(next) => {
        if (next !== mode) onChange(next);
      }}
    />
  );
}

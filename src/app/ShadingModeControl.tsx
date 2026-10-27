import { Icon, SegmentedControl, type SegmentOption } from '../ui-kit';
import type { ShadingMode } from '../viewport';

const eye = <Icon name="eye" size={16} />;

const SHADING_OPTIONS: SegmentOption<ShadingMode>[] = [
  { value: 'lit', label: 'Shaded' },
  { value: 'albedo', label: 'Albedo', short: 'A', hoverIcon: eye },
  { value: 'normal', label: 'Normal', short: 'N', hoverIcon: eye },
  { value: 'rough', label: 'Rough', short: 'R', hoverIcon: eye },
  { value: 'metal', label: 'Metal', short: 'M', hoverIcon: eye },
];

// The one shading-mode control (viewport-layout R6): Shaded | A | N | R | M, at the top of the Materials tab; hovering a map shows an eye.
export function ShadingModeControl({ value, onChange }: { value: ShadingMode; onChange: (mode: ShadingMode) => void }): React.JSX.Element {
  return <SegmentedControl label="Shading mode" options={SHADING_OPTIONS} value={value} onChange={onChange} />;
}

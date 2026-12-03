import { Icon, SegmentedControl, type SegmentOption } from '../ui-kit';
import type { ShadingMode } from '../viewport';

const eye = <Icon name="eye" size={16} />;

const SHADING_OPTIONS: SegmentOption<ShadingMode>[] = [
  { value: 'lit', label: 'Shaded', hint: 'Shows the finished material, lit by the environment.' },
  { value: 'albedo', label: 'Albedo', short: 'A', hoverIcon: eye, hint: 'Shows only the base colour, with no lighting.' },
  { value: 'normal', label: 'Normal', short: 'N', hoverIcon: eye, hint: 'Shows the normal map as colours.' },
  { value: 'rough', label: 'Rough', short: 'R', hoverIcon: eye, hint: 'Shows roughness as grey: white is matte, black is shiny.' },
  { value: 'metal', label: 'Metal', short: 'M', hoverIcon: eye, hint: 'Shows metalness as grey: white is metal, black is not.' },
];

// The one shading-mode control (viewport-layout R6): Shaded | A | N | R | M, at the top of the Materials tab; hovering a map shows an eye.
export function ShadingModeControl({ value, onChange }: { value: ShadingMode; onChange: (mode: ShadingMode) => void }): React.JSX.Element {
  return <SegmentedControl tutorial="shading-mode" label="Shading mode" options={SHADING_OPTIONS} value={value} onChange={onChange} />;
}

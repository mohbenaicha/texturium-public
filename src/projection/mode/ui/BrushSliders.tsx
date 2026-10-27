import { Slider } from '../../../ui-kit';
import type { BrushSettings } from '../modeStore';

interface BrushSlidersProps {
  brush: BrushSettings;
  onChange: (patch: Partial<BrushSettings>) => void;
  disabled?: boolean;
}

// R8: Size (pixels), Strength (1-100) and Softness (shown as a percentage, kept as 0-1).
export function BrushSliders({ brush, onChange, disabled = false }: BrushSlidersProps): React.JSX.Element {
  return (
    <>
      <Slider layout="row" label="Size" value={brush.sizePx} min={5} max={300} disabled={disabled} format={(value) => `${Math.round(value)} px`} onChange={(sizePx) => onChange({ sizePx })} />
      <Slider layout="row" label="Strength" value={brush.strength} min={1} max={100} disabled={disabled} format={(value) => `${Math.round(value)}`} onChange={(strength) => onChange({ strength })} />
      <Slider layout="row" label="Softness" value={Math.round(brush.softness * 100)} min={0} max={100} disabled={disabled} format={(value) => `${value}%`} onChange={(percent) => onChange({ softness: percent / 100 })} />
    </>
  );
}

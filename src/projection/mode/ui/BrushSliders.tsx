import { Slider } from '../../../ui-kit';
import type { SetKind } from '../../engine';
import { MODE_AVAILABILITY } from '../modeAvailability';
import type { BrushSettings } from '../modeStore';

interface BrushSlidersProps {
  brush: BrushSettings;
  kind?: SetKind; // a slider the kind does not use is drawn disabled at its fixed value, with "Not used for masks." (mask-mode R5)
  onChange: (patch: Partial<BrushSettings>) => void;
  disabled?: boolean;
}

// R8: Size (pixels), Strength (1-100) and Softness (shown as a percentage, kept as 0-1).
export function BrushSliders({ brush, kind = 'albedo', onChange, disabled = false }: BrushSlidersProps): React.JSX.Element {
  const controls = MODE_AVAILABILITY[kind].brushControls;
  return (
    <>
      <Slider layout="row" label="Size" hint="The brush diameter in screen pixels." value={brush.sizePx} min={5} max={300} disabled={disabled} format={(value) => `${Math.round(value)} px`} onChange={(sizePx) => onChange({ sizePx })} />
      {controls.strength && (
        <Slider
          layout="row"
          label="Strength"
          hint="How much each stroke changes the layer's coverage."
          value={brush.strength}
          min={1}
          max={100}
          disabled={disabled}
          format={(value) => `${Math.round(value)}`}
          onChange={(strength) => onChange({ strength })}
        />
      )}
      {controls.softness && (
        <Slider
          layout="row"
          label="Softness"
          hint="How gradually the brush fades out toward its edge."
          value={Math.round(brush.softness * 100)}
          min={0}
          max={100}
          disabled={disabled}
          format={(value) => `${value}%`}
          onChange={(percent) => onChange({ softness: percent / 100 })}
        />
      )}
    </>
  );
}

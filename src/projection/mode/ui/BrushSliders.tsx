import { Slider } from '../../../ui-kit';
import type { SetKind } from '../../engine';
import { MODE_AVAILABILITY, NOT_USED_FOR_MASKS } from '../modeAvailability';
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
      <Slider
        layout="row"
        label="Strength"
        hint={controls.strength ? "How much each stroke changes the layer's coverage." : NOT_USED_FOR_MASKS}
        value={controls.strength ? brush.strength : 100}
        min={1}
        max={100}
        disabled={disabled || !controls.strength}
        format={(value) => `${Math.round(value)}`}
        onChange={(strength) => onChange({ strength })}
      />
      <Slider
        layout="row"
        label="Softness"
        hint={controls.softness ? 'How gradually the brush fades out toward its edge.' : NOT_USED_FOR_MASKS}
        value={controls.softness ? Math.round(brush.softness * 100) : 0}
        min={0}
        max={100}
        disabled={disabled || !controls.softness}
        format={(value) => `${value}%`}
        onChange={(percent) => onChange({ softness: percent / 100 })}
      />
    </>
  );
}

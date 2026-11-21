import { Slider } from '../../../ui-kit';

interface MaskOpacitySliderProps {
  opacity: number; // 0-1
  hasUnderlay: boolean; // false: no albedo picture to show under the masks
  onChange: (opacity: number) => void;
  disabled?: boolean;
}

export const NO_UNDERLAY_HINT = 'No albedo to show under the masks.';

// mask-mode R9: how much of the mask colour is shown over the albedo picture; display only, 100% on entering a set.
export function MaskOpacitySlider({ opacity, hasUnderlay, onChange, disabled = false }: MaskOpacitySliderProps): React.JSX.Element {
  return (
    <Slider
      layout="row"
      label="Mask opacity"
      hint={hasUnderlay ? 'How much of the mask colours shows over the albedo picture. Display only: it never changes the bake.' : NO_UNDERLAY_HINT}
      value={Math.round(opacity * 100)}
      min={0}
      max={100}
      disabled={disabled || !hasUnderlay}
      format={(value) => `${value}%`}
      onChange={(percent) => onChange(percent / 100)}
    />
  );
}

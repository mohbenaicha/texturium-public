import { CommitSlider } from '../../../ui-kit';
import { DEFAULT_MAX_ANGLE_DEG, MAX_ANGLE_RANGE_DEG } from '../../engine';

interface MaxAngleSliderProps {
  appliesTo: 'brush' | 'set'; // R38: Brush mode limits new strokes only, Layer mode the set's projection
  degrees: number; // 10 to 90
  onChange: (degrees: number) => void;
  disabled?: boolean;
}

const RANGE = { min: MAX_ANGLE_RANGE_DEG.min, max: MAX_ANGLE_RANGE_DEG.max, step: 1, format: (value: number): string => `${value}°` };

const HINTS = {
  brush: "Limits only new brush strokes: faces turned further than this from an active layer's camera are left alone. Layer mode's angle still applies. 90° adds no limit.",
  set: 'The widest angle between a face and a projection camera at which it still paints that face. 90° is no limit.',
} as const;

// R38 (engine R55, R59): the largest angle between a face and the direction back toward a projection camera at which that camera still
// paints it. Applied when the pointer is released, so the debug view and coverage mask are made again once per change, not per step.
export function MaxAngleSlider({ appliesTo, degrees, onChange, disabled = false }: MaxAngleSliderProps): React.JSX.Element {
  return (
    <CommitSlider
      layout="row"
      label="Max angle"
      hint={HINTS[appliesTo]}
      value={degrees}
      resetTo={DEFAULT_MAX_ANGLE_DEG}
      range={RANGE}
      disabled={disabled}
      onCommit={onChange}
    />
  );
}

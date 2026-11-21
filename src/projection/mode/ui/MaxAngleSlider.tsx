import { CommitSlider } from '../../../ui-kit';
import { DEFAULT_MAX_ANGLE_DEG, MAX_ANGLE_RANGE_DEG } from '../../engine';

interface MaxAngleSliderProps {
  degrees: number; // the set's max projection angle, 10 to 90
  onChange: (degrees: number) => void;
  disabled?: boolean;
}

const RANGE = { min: MAX_ANGLE_RANGE_DEG.min, max: MAX_ANGLE_RANGE_DEG.max, step: 1, format: (value: number): string => `${value}°` };

// R38 (engine R55): the largest angle between a face and the direction back toward a projection camera at which that camera still
// paints it. Applied when the pointer is released, so the debug view and coverage mask are made again once per change, not per step.
export function MaxAngleSlider({ degrees, onChange, disabled = false }: MaxAngleSliderProps): React.JSX.Element {
  return (
    <CommitSlider
      layout="row"
      label="Max angle"
      hint="The widest angle between a face and a projection camera at which it still paints that face. 90° is no limit."
      value={degrees}
      resetTo={DEFAULT_MAX_ANGLE_DEG}
      range={RANGE}
      disabled={disabled}
      onCommit={onChange}
    />
  );
}

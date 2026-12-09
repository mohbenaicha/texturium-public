import { Select } from '../../ui-kit';
import type { UpscaleChoice } from '../upscaleChoice';

interface UpscaleSelectProps {
  value: UpscaleChoice;
  onChange: (choice: UpscaleChoice) => void;
  disabled?: boolean;
}

// Upscale R1: whether Bake first doubles the returned images' size.
export function UpscaleSelect({ value, onChange, disabled = false }: UpscaleSelectProps): React.JSX.Element {
  return (
    <Select
      label="Upscale"
      title="2x makes the returned images twice as large when you bake, for a sharper texture. Some fine grain is lost, and the bake takes longer."
      options={[{ value: 'none', label: 'None' }, { value: '2x', label: '2x' }]}
      value={value}
      disabled={disabled}
      onChange={(choice) => onChange(choice as UpscaleChoice)}
    />
  );
}

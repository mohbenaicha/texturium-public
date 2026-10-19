import { SegmentedControl } from '../../../ui-kit';
import type { Mode, Operation } from '../modeStore';

const BRUSH_OPTIONS: { value: Operation; label: string }[] = [
  { value: 'add', label: 'Add' },
  { value: 'remove', label: 'Remove' },
  { value: 'equalize', label: 'Equalize' },
  { value: 'restore', label: 'Restore' },
];
const LAYER_OPTIONS: { value: Operation; label: string }[] = [
  { value: 'add', label: 'Add/Remove' }, // one segment: the drag direction decides (R11)
  { value: 'equalize', label: 'Equalize' },
];

export interface OperationToggleProps {
  mode: Mode;
  operation: Operation;
  onSelect: (operation: Operation) => void;
  disabled?: boolean;
}

// R7, R9: Add / Remove / Equalize / Restore in Brush mode, Add/Remove | Equalize in Layer mode.
export function OperationToggle({ mode, operation, onSelect, disabled = false }: OperationToggleProps): React.JSX.Element {
  const shown: Operation = mode === 'layer' ? (operation === 'remove' ? 'add' : operation === 'restore' ? 'equalize' : operation) : operation;
  return <SegmentedControl label="Operation" options={mode === 'layer' ? LAYER_OPTIONS : BRUSH_OPTIONS} value={shown} disabled={disabled} onChange={onSelect} />;
}

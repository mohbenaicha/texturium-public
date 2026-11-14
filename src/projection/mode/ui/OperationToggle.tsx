import { SegmentedControl, type SegmentOption } from '../../../ui-kit';
import type { Mode, Operation } from '../modeStore';

const BRUSH_OPTIONS: SegmentOption<Operation>[] = [
  { value: 'add', label: 'Add', hint: 'Paints the active layer onto the surface where you brush.' },
  { value: 'remove', label: 'Remove', hint: 'Erases the active layer where you brush.' },
  { value: 'equalize', label: 'Equalize', hint: 'Evens out how much each layer contributes where you brush.' },
  { value: 'restore', label: 'Restore', hint: 'Puts the original blend back where you brush.' },
];
const LAYER_OPTIONS: SegmentOption<Operation>[] = [
  { value: 'add', label: 'Add/Remove', hint: 'Drag one way to add the layer to a whole view, the other way to remove it.' }, // one segment: the drag direction decides (R11)
  { value: 'equalize', label: 'Equalize', hint: 'Drag to even out how much each layer contributes across a view.' },
];

interface OperationToggleProps {
  mode: Mode;
  operation: Operation;
  onSelect: (operation: Operation) => void;
  disabled?: boolean;
}

// R7, R9: Add / Remove / Equalize / Restore in Brush mode, Add/Remove | Equalize in Layer mode.
export function OperationToggle({ mode, operation, onSelect, disabled = false }: OperationToggleProps): React.JSX.Element {
  const shown: Operation = mode === 'layer' ? (operation === 'remove' ? 'add' : operation === 'restore' ? 'equalize' : operation) : operation;
  return <SegmentedControl label="Operation" hint="What the brush or layer drag does to the projection blend." options={mode === 'layer' ? LAYER_OPTIONS : BRUSH_OPTIONS} value={shown} disabled={disabled} onChange={onSelect} />;
}

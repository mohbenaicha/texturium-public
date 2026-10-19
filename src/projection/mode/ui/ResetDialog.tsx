import { Button, Dialog } from '../../../ui-kit';

export interface ResetDialogProps {
  open: boolean;
  activeLayerCount: number;
  onResetActive: () => void;
  onResetAll: () => void;
  onCancel: () => void;
}

// R14: says what Reset will undo, and asks which layers to reset. Cancel comes first, so it has the focus.
export function ResetDialog({ open, activeLayerCount, onResetActive, onResetAll, onCancel }: ResetDialogProps): React.JSX.Element {
  const none = activeLayerCount === 0;
  return (
    <Dialog
      open={open}
      title="Reset blend"
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="danger" disabled={none} onClick={onResetActive}>
            {none ? 'Reset active layers' : `Reset active layers (${activeLayerCount})`}
          </Button>
          <Button variant="danger" onClick={onResetAll}>
            Reset all layers
          </Button>
        </>
      }
    >
      <p>Reset puts every blend change, layer values and brush paint, of the layers you choose back to the defaults. You can undo it with Ctrl+Z.</p>
      {none && <p>No layer is active, so there is nothing to reset in that scope.</p>}
    </Dialog>
  );
}

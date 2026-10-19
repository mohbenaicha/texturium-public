import { Button, Dialog } from '../../ui-kit';

export interface ConfirmReunwrapDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

// Re-unwrapping replaces the UVs, so everything baked on the old ones is lost; the user has to agree first.
export function ConfirmReunwrapDialog({ open, onCancel, onConfirm }: ConfirmReunwrapDialogProps): React.JSX.Element {
  return (
    <Dialog
      open={open}
      title="Re-unwrap this model?"
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="danger" onClick={onConfirm}>Re-unwrap</Button>
        </>
      }
    >
      <p>This replaces the model's UVs. Baked textures are cleared and every projection set has to be baked again.</p>
    </Dialog>
  );
}

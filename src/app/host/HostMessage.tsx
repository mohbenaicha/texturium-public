import { useState } from 'react';
import { Button, Dialog } from '../../ui-kit';
import type { LeaveFailure } from './hostState';
import './HostPanels.css';

export interface HostMessageProps {
  failure: LeaveFailure | null;
  onRetry: () => void;
  onDiscard: () => void;
}

// Mode R32: shown over the viewport when saving before leaving failed; the set stays open until the person retries or gives up.
export function HostMessage({ failure, onRetry, onDiscard }: HostMessageProps): React.JSX.Element | null {
  const [confirming, setConfirming] = useState(false);
  if (failure === null) return null;
  return (
    <div role="alert" className="host-message">
      <p className="host-message__text">{failure.error.message}</p>
      <div className="host-message__actions">
        <Button variant="primary" onClick={onRetry}>Retry</Button>
        <Button variant="danger" onClick={() => setConfirming(true)}>Leave without saving</Button>
      </div>
      <Dialog
        open={confirming}
        title="Leave without saving?"
        onClose={() => setConfirming(false)}
        actions={
          <>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                onDiscard();
              }}
            >
              Leave without saving
            </Button>
          </>
        }
      >
        Edits that are not saved yet will be lost.
      </Dialog>
    </div>
  );
}

import { Button } from '../../ui-kit';
import '../host/HostPanels.css';

interface SaveEditsMessageProps {
  failure: string | null; // why storing the applied edits failed; null while it did not
  onAnswer: (choice: 'retry' | 'discard') => void;
}

// Mesh edit R33: shown over the viewport, which keeps the edited model, when storing the applied edits failed.
export function SaveEditsMessage({ failure, onAnswer }: SaveEditsMessageProps): React.JSX.Element | null {
  if (failure === null) return null;
  return (
    <div role="alert" className="host-message" data-testid="mesh-edit-save-failed">
      <p className="host-message__text">{failure}</p>
      <div className="host-message__actions">
        <Button variant="primary" onClick={() => onAnswer('retry')}>Retry</Button>
        <Button variant="danger" onClick={() => onAnswer('discard')}>Discard edits</Button>
      </div>
    </div>
  );
}

import { Button } from '../../ui-kit';
import type { SavedSetRow } from './loadSavedSetRows';
import './HostPanels.css';

export interface SavedSetsListProps {
  rows: readonly SavedSetRow[];
  disabledReason: string | null; // why Enter is off (read-only, a task running); null when it is on
  enterError: string | null; // the message of the last failed entry
  onEnter: (setId: string) => void;
}

// Mode R31, R33: the Projections tab outside projection mode: the project's saved sets, newest first.
export function SavedSetsList({ rows, disabledReason, enterError, onEnter }: SavedSetsListProps): React.JSX.Element {
  return (
    <div className="saved-sets">
      {enterError !== null && <p role="alert" className="saved-sets__error">{enterError}</p>}
      {disabledReason !== null && <p className="saved-sets__hint">{disabledReason}</p>}
      {rows.length === 0 && <p className="saved-sets__hint">No projection sets yet. Use Generate.</p>}
      <ul className="saved-sets__rows">
        {rows.map((row) =>
          row.ok ? (
            <li key={row.set.id} className="saved-sets__row">
              <div className="saved-sets__text">
                <time dateTime={row.set.createdAt}>{new Date(row.set.createdAt).toLocaleString()}</time>
                <span className="saved-sets__prompt">{row.set.prompt}</span>
                {row.set.status === 'needs-rebake' && <span className="saved-sets__mark">Needs re-bake</span>}
              </div>
              <Button variant="primary" disabled={disabledReason !== null} onClick={() => onEnter(row.set.id)}>
                Enter
              </Button>
            </li>
          ) : (
            <li key={row.setId} className="saved-sets__row">
              <p className="saved-sets__error">{row.message}</p>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

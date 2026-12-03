import { useEffect, useRef, useState } from 'react';
import { Button, ConfirmDialog, Icon, IconButton } from '../../ui-kit';
import type { SavedSetRow } from './loadSavedSetRows';
import { setKindStepsOf } from './setKindSteps';
import './HostPanels.css';

interface SavedSetsListProps {
  rows: readonly SavedSetRow[];
  disabledReason: string | null; // why Enter and Delete are off (read-only, a task running); null when they are on
  enterError: string | null; // the message of the last failed entry or delete
  onEnter: (setId: string) => void;
  onDelete: (setId: string) => Promise<void>; // after the person confirmed
}

const rowSetId = (row: SavedSetRow): string => (row.ok ? row.set.id : row.setId);

function describeRow(row: SavedSetRow): string {
  return row.ok ? `"${row.set.prompt}" from ${new Date(row.set.createdAt).toLocaleString()}` : 'This set, which cannot be read,';
}

// Mode R31, R33, R35: the Projections tab outside projection mode: the project's saved sets, newest first.
export function SavedSetsList({ rows, disabledReason, enterError, onEnter, onDelete }: SavedSetsListProps): React.JSX.Element {
  const [asking, setAsking] = useState<SavedSetRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null); // after a delete: the position whose Delete button takes the focus

  useEffect(() => {
    const position = focusAt.current;
    if (position === null || asking !== null) return; // once the dialog is closed and the rows are read again
    focusAt.current = null;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('button[aria-label="Delete set"]');
    const target = buttons?.[Math.min(position, buttons.length - 1)];
    (target ?? list.current)?.focus();
  }, [rows, asking]);

  const confirmDelete = async (): Promise<void> => {
    if (asking === null || deleting) return;
    setDeleting(true);
    focusAt.current = rows.findIndex((row) => rowSetId(row) === rowSetId(asking));
    try {
      await onDelete(rowSetId(asking));
    } finally {
      setDeleting(false);
      setAsking(null);
    }
  };

  return (
    <div className="saved-sets" data-tutorial="saved-sets">
      {enterError !== null && <p role="alert" className="saved-sets__error">{enterError}</p>}
      {disabledReason !== null && <p className="saved-sets__hint">{disabledReason}</p>}
      {rows.length === 0 && <p className="saved-sets__hint">No projection sets yet. Use Generate.</p>}
      <ul className="saved-sets__rows" ref={list} tabIndex={-1}>
        {rows.map((row) => {
          const remove = (
            <IconButton label="Delete set" icon={<Icon name="trash" />} disabled={disabledReason !== null} onClick={() => setAsking(row)} />
          );
          const ofKind = row.ok ? setKindStepsOf(row.set).describeRow(row.set) : null;
          return row.ok ? (
            <li key={row.set.id} className="saved-sets__row">
              <div className="saved-sets__text">
                <time dateTime={row.set.createdAt}>{new Date(row.set.createdAt).toLocaleString()}</time>
                <span className="saved-sets__prompt">{row.set.prompt}</span>
                {ofKind !== null && (
                  <>
                    <span className="saved-sets__mark">{ofKind.mark}</span>
                    <span className="saved-sets__count">{ofKind.detail}</span>
                  </>
                )}
                {row.set.status === 'needs-rebake' &&<span className="saved-sets__mark">Needs re-bake</span>}
              </div>
              <div className="saved-sets__actions">
                <Button variant="primary" disabled={disabledReason !== null} onClick={() => onEnter(row.set.id)}>
                  Enter
                </Button>
                {remove}
              </div>
            </li>
          ) : (
            <li key={row.setId} className="saved-sets__row">
              <p className="saved-sets__error">{row.message}</p>
              <div className="saved-sets__actions">{remove}</div>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        title="Delete this projection set?"
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setAsking(null)}
      >
        {asking !== null && <p>{`${describeRow(asking)}: its layer values, brush edits and baked texture are removed from this browser. This cannot be undone.`}</p>}
      </ConfirmDialog>
    </div>
  );
}

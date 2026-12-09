import type { ReactNode } from 'react';
import { Icon, IconButton, LoadingOverlay, Tooltip } from '../../../ui-kit';
import type { AssignmentItem } from './assignmentTypes';

interface ItemRowProps {
  label: string; // the group's accessible name
  busy: string | undefined;
  items: readonly AssignmentItem[];
  assigned: ReadonlyMap<number, number>; // the items that are on an image, with the number of the first image that holds each
  assignedNote?: ((imageNumber: number) => string) | undefined; // the words under an assigned item (prep R22a)
  picked: number | null;
  lead?: ReactNode; // before the items (custom R53: Add snapshot)
  extra?: ReactNode; // after the items: chips that are shown but never dragged (the Metal-Roughness chip)
  onPick: (id: number) => void;
  onUnassign: (id: number) => void;
  onRemove: (item: AssignmentItem) => void; // only ever called for an item that has its own onRemove
  onDragStart:(id: number, event: React.DragEvent) => void;
  onDrop: (event: React.DragEvent) => void; // dropping an assigned item on the row unassigns it
  onDragEnter: (event: React.DragEvent) => void; // the row says what a drop here would do
  onDragLeave: (event: React.DragEvent) => void;
  targeted: boolean; // the arrow-key marker of a picked item is on the row
  onKeyDown: (id: number, event: React.KeyboardEvent) => void;
  onKeyUp: (event: React.KeyboardEvent) => void;
}

/** Custom R3, R54: the items in order, each with its name and marks over its picture. One is dragged onto a card; the row is also where an assigned item is dropped to unassign it. A click or Space picks one up for the keyboard path. */
export function ItemRow({ label, busy, items, assigned, assignedNote, picked, lead, extra, onPick, onUnassign, onRemove, onDragStart, onDrop, onDragEnter, onDragLeave, targeted, onKeyDown, onKeyUp }: ItemRowProps): React.JSX.Element {
  return (
    <div className="setup-snapshots" data-tutorial="setup-items" role="group" aria-label={label} data-target={targeted ? 'true' : 'false'} onDragEnter={onDragEnter} onDragOver={(event) => event.preventDefault()} onDragLeave={onDragLeave} onDrop={onDrop}>
      {lead}
      {items.map((item) => {
        const pickButton = (
          <button type="button" className="setup-snapshots__button" aria-label={item.name} aria-pressed={picked === item.id} draggable onDragStart={(event) => onDragStart(item.id, event)} onClick={() => onPick(item.id)} onKeyDown={(event) => onKeyDown(item.id, event)} onKeyUp={onKeyUp}>
            {item.thumb}
          </button>
        );
        return (
        <figure key={item.id} className="setup-snapshots__item" data-assigned={assigned.has(item.id) ? 'true' : 'false'}>
          <div className="setup-snapshots__frame">
            {item.note === undefined ? pickButton : <Tooltip heading={item.name} text={item.note}>{pickButton}</Tooltip>}
            <figcaption>{item.name}</figcaption>
            {assigned.has(item.id) && item.pinned !== true && (
              <span className="setup-snapshots__mark setup-snapshots__mark--unassign">
                <IconButton compact label={`Unassign ${item.name}`} icon={<Icon name="unassign" size={14} />} onClick={() => onUnassign(item.id)} />
              </span>
            )}
            {item.onRemove !== undefined && (
              <span className="setup-snapshots__mark setup-snapshots__mark--remove">
                <IconButton compact label={`Remove ${item.name}`} icon={<Icon name="close" size={10} />} onClick={() => onRemove(item)} />
              </span>
            )}
          </div>
          {assignedNote !== undefined && assigned.has(item.id) && <span className="setup-snapshots__where">{assignedNote(assigned.get(item.id) ?? 0)}</span>}
        </figure>
        );
      })}
      {extra}
      {busy !== undefined && <LoadingOverlay label={busy} />}
    </div>
  );
}

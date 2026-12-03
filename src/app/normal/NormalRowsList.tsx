import { Button } from '../../ui-kit';
import type { NormalRowView } from './useNormalReauthor';
import '../host/HostPanels.css';

interface NormalRowsListProps {
  rows: readonly NormalRowView[];
  onEnter: (pictureId: string) => void;
}

/** normal-reauthor R1, R2: one row per generated normal map, newest first. Enter is off, with the reason as its tooltip, while the table of R2 refuses it. */
export function NormalRowsList({ rows, onEnter }: NormalRowsListProps): React.JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <ul className="saved-sets__rows" data-tutorial="normal-rows" aria-label="Normal maps">
      {rows.map((row) => (
        <li key={row.pictureId} className="saved-sets__row">
          <div className="saved-sets__text">
            <span className="saved-sets__prompt">Normal map</span>
            <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
            <span className="saved-sets__mark">{row.inUse ? 'In use' : 'Previously generated'}</span>
          </div>
          <div className="saved-sets__actions">
            <Button variant="primary" disabled={row.disabledReason !== null} {...(row.disabledReason === null ? {} : { title: row.disabledReason })} onClick={() => onEnter(row.pictureId)}>
              Enter
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

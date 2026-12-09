import type { ReactNode } from 'react';
import { Icon, IconButton } from '../../../ui-kit';
import type { AssignmentItem } from './assignmentTypes';
import './ViewTile.css';

interface ViewTileProps {
  item: AssignmentItem;
  imageNumber: number;
  caption?: boolean; // false where the picture names itself
  children: ReactNode; // the picture
  onRemove: () => void;
  onDragStart: (event: React.DragEvent) => void;
}

/** Custom R54: one picture on a card, with its name and remove mark over it; dragged to another card or back to the strip. A pinned item stays. */
export function ViewTile({ item, imageNumber, caption = true, children, onRemove, onDragStart }: ViewTileProps): React.JSX.Element {
  const pinned = item.pinned === true;
  return (
    <span className="setup-view" draggable={!pinned} {...(pinned ? {} : { onDragStart })}>
      {children}
      {caption && <span className="setup-view__caption">{item.name}</span>}
      {!pinned && <IconButton label={`Remove ${item.name} from image ${imageNumber}`} icon={<Icon name="close" size={10} />} compact onClick={onRemove} />}
    </span>
  );
}

import type { ReactNode } from 'react';

/** Prep S3 R22: something that is assigned to an image: a perspective (projection) or a map (materials). It holds no camera, trim or atlas word. */
export interface AssignmentItem {
  id: number;
  name: string;
  thumb: ReactNode; // what the item looks like in the row and on a card
  pinned?: boolean; // stays on its image: no remove button, no Unassign
  note?: string; // tooltip of the item in the row
  onRemove?: () => void; // given: the row offers to remove the item altogether (custom-cameras R16)
}

/** Custom R54: the host wraps each picture of a card's preview in this, and the overlay adds the item's caption, remove mark and drag. `caption: false` where the picture names itself. */
export type ViewFrame = (itemId: number, picture: ReactNode, options?: { caption: boolean }) => ReactNode;

/** One image card as the host draws it; the overlay adds the drag, drop and keyboard behaviour. */
export interface AssignmentCardView {
  itemIds: number[];
  lead?: boolean; // whether the card wears the Lead marker; left out: the first card is the lead (projection), materials mark the card holding Albedo
  preview?: ((frame: ViewFrame) => ReactNode) | null; // left out: no preview area at all; null: the empty drop frame with its text (prep S3 R27). With items and no preview, the items are shown there
  below?: ReactNode; // under the drop area (a caveat, say)
  settings: ReactNode; // the card's settings line and anything the host says about them
}

/** The words the overlay shows; the host owns every noun that is not "image". */
export interface AssignmentLabels {
  region: string; // the overlay's accessible name
  row: string; // the item row's group name
  emptyDrop: string; // an empty card's drop text
  busy?: string; // a loading cover over the row while its thumbnails are made
  assignedTo?: (imageNumber: number) => string; // the note under an item that is on an image; no note when the host gives none
}

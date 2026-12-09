// Generate R19: what a run does with the set it saved.
import type { ProjectionSession } from '../../projection/engine';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';

export const SAVED_NOT_OPENED = 'The set is saved. Open it from the Projections tab.';

// The set is entered while its project is still shown, else its session is given back. Returns the notice to show, null for none.
export function openGeneratedSet(
  { set, session }: { set: SavedSetRecord; session: ProjectionSession },
  isCurrent: boolean,
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean, // false: the host refused and disposed the session
): string | null {
  if (!isCurrent) {
    session.dispose(); // the set stays saved; nobody is left to show it
    return null;
  }
  return enterGenerated(set, session) ? null : SAVED_NOT_OPENED;
}

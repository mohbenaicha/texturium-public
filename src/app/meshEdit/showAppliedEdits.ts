import { committedGeometry } from '../../meshEdit/view/committedGeometry';
import type { EditSession } from '../../meshEdit/view/editCommands';
import type { Viewport } from '../../viewport';

interface ShowAppliedEditsOptions {
  session: Pick<EditSession, 'meshes'>;
  closeMode(): void;
  viewport: Pick<Viewport, 'replaceModelGeometry'>;
}

/**
 * R25: closes the mode and has the viewport take over the edited geometry in the same tick, so no frame draws the geometry from before the edits.
 * True when the viewport took it over; false when it could not (the caller then loads the stored file once it is stored).
 */
export function showAppliedEdits({ session, closeMode, viewport }: ShowAppliedEditsOptions): boolean {
  const edited = committedGeometry(session.meshes());
  closeMode();
  try {
    return viewport.replaceModelGeometry(edited);
  } catch {
    return false;
  }
}

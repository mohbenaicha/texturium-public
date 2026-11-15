import { ORBIT_SHORTCUTS, type ShortcutSet } from '../viewport';
import { MESH_EDIT_SHORTCUTS } from '../meshEdit/ui/meshEditShortcuts';
import { PROJECTION_SHORTCUTS } from '../projection/mode/ui/projectionShortcuts';

/** App/shortcuts R6: the gestures to list for an open project: mesh edit first, then an open projection set, otherwise the camera. */
export function shortcutSetFor(state: { meshEditRunning: boolean; projectionOpen: boolean }): ShortcutSet {
  if (state.meshEditRunning) return MESH_EDIT_SHORTCUTS;
  return state.projectionOpen ? PROJECTION_SHORTCUTS : ORBIT_SHORTCUTS;
}

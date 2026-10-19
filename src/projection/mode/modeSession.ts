import type { ProjectionSession } from '../engine';

// The part of the engine session that mode uses. Mode never calls exportState, dispose or rebuild: the app owns those.
// Typing mode against this keeps the test double honest: it must offer exactly these members.
export type ModeSession = Pick<
  ProjectionSession,
  | 'getSnapshot'
  | 'on'
  | 'setLayerActive'
  | 'beginStroke'
  | 'endStroke'
  | 'stamp'
  | 'applyLayerDrag'
  | 'undo'
  | 'redo'
  | 'resetLayer'
  | 'resetAll'
  | 'layerCoverageMaterial'
  | 'displayMaterial'
  | 'setDebugProjection'
  | 'bake'
>;

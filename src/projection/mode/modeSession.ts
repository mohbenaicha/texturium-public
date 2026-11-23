import type { Viewport, ViewportHandle } from '../../viewport';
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
  | 'layerWeightPreview'
  | 'weightRevision'
  | 'displayMaterial'
  | 'setDebugProjection'
  | 'setExistingView'
  | 'setMaskOpacity'
  | 'setMaxAngle'
  | 'bake'
>;

// The part of the viewport that mode uses: the camera, the picking handle (never disposed by mode) and the two material calls.
export type ModeViewport = Pick<Viewport, 'camera' | 'flashMaterial' | 'setProjectionMaterial' | 'invalidate'> & { handle: Omit<ViewportHandle, 'dispose'> };

import type { EditDocument } from '../document/EditDocument';
import type { Point } from '../model/geometry';
import { cssTransformOf, fitTransform, panBy, PIXELATED_ABOVE, toImagePoint, zoomAround, type ViewTransform } from './viewMath';

/** An arrow key pans by this part of the stage (R5). */
const PAN_FRACTION = 0.1;

export interface StageView {
  current(): ViewTransform;
  /** Fits the picture into the stage; whether the user has moved the view is left as it was (a relayout). */
  fit(): void;
  /** Fits, and lets later stage resizes refit again. */
  resetToFit(): void;
  /** Refits while the user has not moved the view; afterwards it only re-reads where the stage is. */
  followStageResize(): void;
  /** Re-reads where the stage is. Pointer positions use this reading, so no pointer move reads the layout. */
  refreshStageRect(): void;
  zoom(factor: number, at: Point): void;
  zoomAtCentre(factor: number): void;
  pan(dx: number, dy: number): void;
  /** The pan, in screen pixels, of one arrow-key step in the direction (dx, dy). */
  arrowPanOf(dx: number, dy: number): Point;
  toImage(stagePoint: Point): Point;
  toStage(event: { clientX: number; clientY: number }): Point;
}

/** Where the picture sits in the stage, applied to the canvases as a CSS transform. `onApplied` runs whenever the view changes. */
export function createStageView(stage: HTMLElement, canvases: readonly HTMLElement[], doc: Pick<EditDocument, 'raster'>, onApplied: () => void): StageView {
  let view: ViewTransform = { scale: 1, x: 0, y: 0 };
  let stageRect = stage.getBoundingClientRect();
  let userMovedView = false;

  const apply = (): void => {
    onApplied();
    const transform = cssTransformOf(view);
    const rendering = view.scale > PIXELATED_ABOVE ? 'pixelated' : 'auto';
    for (const canvas of canvases) { canvas.style.transform = transform; canvas.style.imageRendering = rendering; }
  };
  const refreshStageRect = (): void => { stageRect = stage.getBoundingClientRect(); };
  const fit = (): void => {
    refreshStageRect();
    view = fitTransform({ w: stageRect.width, h: stageRect.height }, { w: doc.raster.width, h: doc.raster.height });
    apply();
  };
  const move = (next: ViewTransform): void => { view = next; userMovedView = true; apply(); };
  const zoom = (factor: number, at: Point): void => move(zoomAround(view, at, factor));

  return {
    current: () => view,
    fit,
    resetToFit: () => { userMovedView = false; fit(); },
    followStageResize: () => { if (userMovedView) refreshStageRect(); else fit(); },
    refreshStageRect,
    zoom,
    zoomAtCentre: (factor) => zoom(factor, { x: stageRect.width / 2, y: stageRect.height / 2 }),
    pan: (dx, dy) => move(panBy(view, dx, dy)),
    arrowPanOf: (dx, dy) => ({ x: dx * stageRect.width * PAN_FRACTION, y: dy * stageRect.height * PAN_FRACTION }),
    toImage: (stagePoint) => toImagePoint(view, stagePoint),
    toStage: (event) => ({ x: event.clientX - stageRect.left, y: event.clientY - stageRect.top }),
  };
}

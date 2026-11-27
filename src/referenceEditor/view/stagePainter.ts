import type { DocumentChange, EditDocument } from '../document/EditDocument';
import type { Rect } from '../model/geometry';
import { DirtyTiles } from '../render/dirtyTiles';
import { createFrameScheduler, imageDataOf, paintPicture } from '../render/paintPicture';
import { paintRubberBand, paintSelectionOverlay } from '../render/selectionOverlay';

export interface StagePainter {
  /** Takes in a document change; a relayout resizes the canvases and marks everything. Paints nothing by itself. */
  apply(change: DocumentChange): void;
  mark(rects: readonly Rect[]): void;
  markAll(): void;
  /** The rectangle tool's outline, drawn with every repaint until set to null. */
  setBand(rect: Rect | null): void;
  /** Paints what is marked, now. */
  repaint(): void;
  /** Paints on the next animation frame, once however often it is asked. */
  request(): void;
  cancel(): void;
}

/** Paints the picture and the selection tint onto the two canvases, dirty tiles only. Sizes the canvases to the picture; all is marked at the start. */
export function createStagePainter(
  doc: EditDocument,
  pictureContext: CanvasRenderingContext2D,
  overlayContext: CanvasRenderingContext2D,
  canvases: readonly HTMLCanvasElement[],
  pixelsPerScreenPixel: () => number,
): StagePainter {
  const sizeAndWrap = (): ImageData => {
    for (const canvas of canvases) { canvas.width = doc.raster.width; canvas.height = doc.raster.height; }
    return imageDataOf(doc.raster);
  };
  let image = sizeAndWrap();
  const dirty = new DirtyTiles(doc.raster.width, doc.raster.height);
  dirty.markAll();
  let band: Rect | null = null;

  const repaint = (): void => {
    const rects = dirty.drain();
    if (rects.length > 0) {
      paintPicture(pictureContext, image, rects);
      paintSelectionOverlay(overlayContext, doc.mask, rects);
    }
    if (band !== null) paintRubberBand(overlayContext, band, pixelsPerScreenPixel());
  };
  const scheduler = createFrameScheduler(repaint);
  const mark = (rects: readonly Rect[]): void => { for (const rect of rects) dirty.mark(rect); };

  return {
    apply(change) {
      if (change.relayout) { image = sizeAndWrap(); dirty.resize(doc.raster.width, doc.raster.height); }
      else if (change.dirty === 'all') dirty.markAll();
      else mark(change.dirty);
    },
    mark,
    markAll: () => dirty.markAll(),
    setBand: (rect) => { band = rect; },
    repaint,
    request: () => scheduler.request(),
    cancel: () => scheduler.cancel(),
  };
}

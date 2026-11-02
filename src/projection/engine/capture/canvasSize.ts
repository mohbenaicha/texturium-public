import type { CanvasSize } from './layout/layoutTypes';

// The standard atlas is square and passes its side; a custom sheet passes its canvas.
export function toCanvasSize(canvas: number | CanvasSize): CanvasSize {
  return typeof canvas === 'number' ? { width: canvas, height: canvas } : canvas;
}

const MIN_ZOOM = 100;
const MAX_ZOOM = 800;
const WHEEL_ZOOM_RATE = 0.0015; // natural-log zoom per wheel delta unit: one 100-unit notch is about 16 %
const WHEEL_LINE_UNITS = 16; // a wheel that reports lines instead of pixels

// Where the UV picture sits in its square frame: the zoom in percent (100 fits the frame) and the picture's top-left corner in frame pixels.
export interface UvView {
  zoom: number;
  x: number;
  y: number;
}

export const FITTED_VIEW: UvView = { zoom: 100, x: 0, y: 0 };

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const pictureSide = (frameSide: number, zoom: number): number => (frameSide * zoom) / 100;

// The picture can be moved only while it covers the frame: its edges never come inside the frame.
function clampOffset(offset: number, frameSide: number, zoom: number): number {
  return clamp(offset, frameSide - pictureSide(frameSide, zoom), 0);
}

export function clampZoom(zoom: number): number {
  return clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

// The picture at the given zoom, centred in the frame (a zoom set from the slider).
export function centreView(zoom: number, frameSide: number): UvView {
  const level = clampZoom(zoom);
  const offset = (frameSide - pictureSide(frameSide, level)) / 2;
  return { zoom: level, x: offset, y: offset };
}

// The view after a wheel turn at a frame point: the picture point under the pointer stays under it.
export function zoomViewAt(view: UvView, wheelDelta: number, deltaMode: number, pointer: { x: number; y: number }, frameSide: number): UvView {
  const delta = deltaMode === 1 ? wheelDelta * WHEEL_LINE_UNITS : wheelDelta;
  const zoom = clampZoom(view.zoom * Math.exp(-delta * WHEEL_ZOOM_RATE));
  if (zoom === view.zoom) return view;
  const before = pictureSide(frameSide, view.zoom);
  const after = pictureSide(frameSide, zoom);
  const u = (pointer.x - view.x) / before;
  const w = (pointer.y - view.y) / before;
  return { zoom, x: clampOffset(pointer.x - u * after, frameSide, zoom), y: clampOffset(pointer.y - w * after, frameSide, zoom) };
}

// The view after a drag: the picture follows the pointer from where the drag began.
export function panViewBy(start: UvView, dx: number, dy: number, frameSide: number): UvView {
  return { zoom: start.zoom, x: clampOffset(start.x + dx, frameSide, start.zoom), y: clampOffset(start.y + dy, frameSide, start.zoom) };
}

// The view as a clip-space transform for the graphics card: clip x = u * scale + offsetX, clip y = v * scale + offsetY (v points up).
export function uvToClip(view: UvView, frameSide: number): { scale: number; offsetX: number; offsetY: number } {
  const picture = view.zoom / 100;
  return { scale: 2 * picture, offsetX: (2 * view.x) / frameSide - 1, offsetY: 1 - (2 * view.y) / frameSide - 2 * picture };
}

// The same view in a frame of another size.
export function resizeView(view: UvView, oldSide: number, newSide: number): UvView {
  const scale = newSide / oldSide;
  return { zoom: view.zoom, x: clampOffset(view.x * scale, newSide, view.zoom), y: clampOffset(view.y * scale, newSide, view.zoom) };
}

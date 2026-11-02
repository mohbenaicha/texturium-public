// Resolves after the browser has drawn the next frame (a task queued from inside a frame callback runs after that frame is painted).
// Called before the engine's blocking work so what the page shows by then (the projecting overlay, viewport-layout R35) is on screen.
export function waitForPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

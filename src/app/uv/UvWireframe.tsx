import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UvLayout } from './readUvLayout';
import { useDevicePixelRatio } from './useDevicePixelRatio';
import { createUvRenderer, type UvRenderer } from './uvRenderer';
import { centreView, FITTED_VIEW, panViewBy, resizeView, zoomViewAt, type UvView } from './uvView';

const FALLBACK_FRAME_PX = 260; // the frame's side before it is measured, and where it cannot be (no layout)
const MAX_CANVAS_PX = 4096;
const WHEEL_SETTLE_MS = 300; // after this long without a wheel turn, a zoom from the store is a slider change

interface UvWireframeProps {
  layout: UvLayout;
  zoom: number; // percent, from the Zoom slider
  onZoomChange: (zoom: number) => void; // the wheel and a double-click report the new whole percent
}

// The UV layout in a square frame the width of its panel: every triangle outlined (v points up), zoomed with the wheel toward the pointer, panned by dragging, reset by a double-click.
// The canvas is the size of the frame and is redrawn at most once per animation frame; the view lives in a ref so a wheel or drag step never goes through React.
export function UvWireframe({ layout, zoom, onZoomChange }: UvWireframeProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ratio = useDevicePixelRatio();
  const [side, setSide] = useState(FALLBACK_FRAME_PX);
  const pixels = Math.min(MAX_CANVAS_PX, Math.round(side * ratio));
  const view = useRef<UvView>(FITTED_VIEW);
  const viewSide = useRef(side); // the frame side that `view` is expressed in
  const drag = useRef<{ pointerId: number; fromX: number; fromY: number; start: UvView } | null>(null);
  const dirty = useRef(false);
  const waiting = useRef<number | null>(null);
  const renderer = useRef<UvRenderer | null>(null);
  const lastWheelAt = useRef(Number.NEGATIVE_INFINITY);

  const paint = (): void => {
    dirty.current = false;
    const element = canvas.current;
    if (element === null) return;
    // the canvas's own `currentColor` came out black on the dark background, so the computed colour is passed
    renderer.current?.draw(view.current, viewSide.current, getComputedStyle(element).color || 'currentColor');
  };

  const requestPaint = (): void => {
    dirty.current = true;
    if (waiting.current !== null) return;
    waiting.current = requestAnimationFrame(() => {
      waiting.current = null;
      if (dirty.current) paint();
    });
  };

  const showView = (next: UvView): void => {
    const now = view.current;
    if (next.zoom === now.zoom && next.x === now.x && next.y === now.y) return;
    view.current = next;
    requestPaint();
  };

  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null) return;
    const measure = (): void => setSide(element.clientWidth || FALLBACK_FRAME_PX);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Layout effects, in this order, so a resized canvas (which the browser clears) is drawn again before the browser paints.
  useLayoutEffect(() => {
    view.current = resizeView(view.current, viewSide.current, side);
    viewSide.current = side;
  }, [side]);

  useLayoutEffect(() => {
    // a zoom that did not come from the wheel (the slider) zooms about the centre of the frame; while the wheel turns, the zoom coming back from the store lags behind the picture, so it waits until the wheel has settled
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = (): void => {
      const wait = WHEEL_SETTLE_MS - (performance.now() - lastWheelAt.current);
      if (wait > 0) {
        timer = setTimeout(follow, wait);
        return;
      }
      if (Math.round(view.current.zoom) !== zoom) showView(centreView(zoom, viewSide.current));
    };
    follow();
    return () => clearTimeout(timer);
  }, [zoom]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    renderer.current = createUvRenderer(element, layout, requestPaint);
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [layout]);

  useLayoutEffect(() => {
    paint(); // reads the layout's renderer, the view and the pixel size, so it runs when the layout or the pixel size changes
  }, [layout, pixels]);

  useEffect(
    () => () => {
      if (waiting.current !== null) cancelAnimationFrame(waiting.current);
    },
    [],
  );

  useEffect(() => {
    const element = frame.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault(); // the page does not scroll while the picture zooms
      lastWheelAt.current = performance.now();
      const bounds = element.getBoundingClientRect();
      const before = view.current;
      const next = zoomViewAt(before, event.deltaY, event.deltaMode, { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, viewSide.current);
      showView(next);
      if (Math.round(next.zoom) !== Math.round(before.zoom)) onZoomChange(Math.round(next.zoom));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [onZoomChange]);

  return (
    <div
      ref={frame}
      className="uv-tab__frame"
      data-testid="uv-frame"
      onPointerDown={(event) => {
        if (event.button !== 0 && event.button !== 1) return;
        drag.current = { pointerId: event.pointerId, fromX: event.clientX, fromY: event.clientY, start: view.current };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => {
        const held = drag.current;
        if (held === null || held.pointerId !== event.pointerId) return;
        showView(panViewBy(held.start, event.clientX - held.fromX, event.clientY - held.fromY, viewSide.current));
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => {
        const wasZoomed = Math.round(view.current.zoom) !== 100;
        showView(FITTED_VIEW);
        if (wasZoomed) onZoomChange(100);
      }}
    >
      <canvas ref={canvas} className="uv-tab__canvas" width={pixels} height={pixels} aria-label="UV layout" role="img" />
    </div>
  );
}

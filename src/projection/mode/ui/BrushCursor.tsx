import { useEffect, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { Vector3 } from 'three';
import type { ViewportHandle } from '../../../viewport';
import { MODE_AVAILABILITY } from '../modeAvailability';
import { modeStore, type ModeState } from '../modeStore';
import { useModeSelector } from './useModeSelector';
import './BrushCursor.css';

interface BrushCursorProps {
  handle: Pick<ViewportHandle, 'canvasElement' | 'pickSurfacePoint' | 'worldRadiusAt' | 'pixelsAt' | 'onCameraChange'>;
  store?: StoreApi<ModeState>;
  strokeRadiusWorld: () => number | null; // the radius fixed at stroke start while a stroke is open (the brush tool owns it)
  clock?: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;
}

interface PointerSpot {
  x: number; // relative to the canvas corner
  y: number;
  point: Vector3 | null; // the model point under the pointer, null when there is none
}

/**
 * R21, R22: the brush cursor of Brush mode, an SVG circle at the pointer: the outer circle is the brush size in pixels, the number is the
 * strength, the inner circle is the fully hard part (hardness x the outer radius). While a stroke is open the circle keeps the stroke's world
 * size, so it follows zoom. The surface is picked at most once per animation frame and again when the camera moves.
 */
export function BrushCursor({ handle, store = modeStore, strokeRadiusWorld, clock = window }: BrushCursorProps): React.JSX.Element | null {
  const mode = useModeSelector(store, (state) => state.mode);
  const brush = useModeSelector(store, (state) => state.brush);
  const kind = useModeSelector(store, (state) => state.kind);
  const [spot, setSpot] = useState<PointerSpot | null>(null);

  useEffect(() => {
    const canvas = handle.canvasElement;
    let last: { clientX: number; clientY: number } | null = null;
    let frame: number | null = null;

    const cancelFrame = (): void => {
      if (frame !== null) clock.cancelAnimationFrame(frame);
      frame = null;
    };
    const refresh = (): void => {
      if (last === null) return;
      cancelFrame(); // a pick now takes over the pointer frame that was waiting: one pick per frame
      const rect = canvas.getBoundingClientRect();
      const hit = handle.pickSurfacePoint(last.clientX, last.clientY);
      setSpot({ x: last.clientX - rect.left, y: last.clientY - rect.top, point: hit?.point ?? null });
    };
    const onMove = (event: Event): void => {
      const { clientX, clientY } = event as MouseEvent;
      last = { clientX, clientY };
      frame ??= clock.requestAnimationFrame(() => {
        frame = null;
        refresh();
      });
    };
    const onLeave = (): void => {
      last = null;
      cancelFrame();
      setSpot(null);
    };

    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    const offCamera = handle.onCameraChange(refresh);
    return () => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      offCamera();
      cancelFrame();
      setSpot(null); // the pointer position belongs to this canvas
    };
  }, [handle, clock]);

  if (mode !== 'brush' || spot === null) return null;
  const outer = spot.point === null ? brush.sizePx : handle.pixelsAt(spot.point, strokeRadiusWorld() ?? handle.worldRadiusAt(spot.point, brush.sizePx));
  const inner = outer * (1 - brush.softness);
  const { strength, softness } = MODE_AVAILABILITY[kind].brushControls; // mask-mode R7: what the kind does not use is not drawn
  return (
    <svg className="brush-cursor" data-testid="brush-cursor" style={{ left: `${spot.x}px`, top: `${spot.y}px`, pointerEvents: 'none' }} width={1} height={1} aria-hidden="true">
      <circle data-part="outer" r={outer} />
      {softness && <circle data-part="inner" r={inner} />}
      {strength && (
        <text textAnchor="middle" dominantBaseline="central">
          {Math.round(brush.strength)}
        </text>
      )}
    </svg>
  );
}

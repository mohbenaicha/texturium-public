import { useEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { ViewportHandle } from '../../../viewport';
import { computeAccents } from '../input/computeAccents';
import type { Direction } from '../input/pickClosestLayer';
import { modeStore, type ModeState } from '../modeStore';
import { useModeSelector } from './useModeSelector';
import './AccentOverlay.css';

interface AccentOverlayProps {
  handle: Pick<ViewportHandle, 'canvasElement' | 'onCameraChange'>;
  viewDirections: readonly Direction[]; // the six core cameras, in layer order
  enabledLayers?: readonly boolean[]; // custom R22: the layers whose camera has an image; the others are never lit
  store?: StoreApi<ModeState>;
  holdMs?: number; // how long the border channel stays after the right button goes up
}

const RIGHT_BUTTON = 2;

// True while the right mouse button is held on the canvas and for holdMs after it goes up (R18).
function useOrbiting(canvas: HTMLCanvasElement, holdMs: number): boolean {
  const [orbiting, setOrbiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearTimer = (): void => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
    const onDown = (event: Event): void => {
      if ((event as MouseEvent).button !== RIGHT_BUTTON) return;
      clearTimer();
      setOrbiting(true);
    };
    const endOrbit = (): void => {
      clearTimer();
      timer.current = setTimeout(() => {
        timer.current = null;
        setOrbiting(false);
      }, holdMs);
    };
    // Only the right button's release ends it; a cancelled pointer (reported with no button) or a window that loses focus ends it whatever the button.
    const onUp = (event: Event): void => {
      if ((event as MouseEvent).button === RIGHT_BUTTON) endOrbit();
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', endOrbit);
    window.addEventListener('blur', endOrbit);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', endOrbit);
      window.removeEventListener('blur', endOrbit);
      clearTimer();
    };
  }, [canvas, holdMs]);

  return orbiting;
}

/**
 * R18: six numbered chips that show one of two channels, never both. The background channel lights the active layers; while the user orbits
 * (right button held, and a moment after) the border channel lights the up to three core cameras nearest to the orbit camera instead.
 */
export function AccentOverlay({ handle, viewDirections, enabledLayers, store = modeStore, holdMs = 600 }: AccentOverlayProps): React.JSX.Element {
  const activeLayers = useModeSelector(store, (state) => state.activeLayers);
  const orbiting = useOrbiting(handle.canvasElement, holdMs);
  const [direction, setDirection] = useState<Direction | null>(null);

  useEffect(() => handle.onCameraChange((viewDirection) => setDirection({ x: viewDirection.x, y: viewDirection.y, z: viewDirection.z })), [handle]);

  const { channel, lit } = computeAccents({ activeLayers, orbiting, orbitViewDirection: direction, viewDirections, ...(enabledLayers ? { enabledLayers } : {}) });
  return (
    <div className="accent-overlay" data-testid="accent-overlay" data-channel={channel} aria-hidden="true">
      {lit.map((on, layer) => (
        <span key={layer} className="accent-overlay__chip" data-accent={on ? channel : 'none'}>
          {layer + 1}
        </span>
      ))}
    </div>
  );
}

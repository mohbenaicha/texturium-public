import type { StoreApi } from 'zustand';
import type { BrushStamp, EngineError, Result } from '../../engine';
import type { ViewportHandle } from '../../../viewport';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';

export interface BrushStrokeDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'getSnapshot' | 'beginStroke' | 'endStroke' | 'stamp'>;
  handle: Pick<ViewportHandle, 'pickSurfacePoint' | 'worldRadiusAt'>;
  onEdited: () => void; // after a closed stroke (the app autosaves)
  onError: (error: EngineError) => void;
}

export interface BrushStroke {
  start(clientX: number, clientY: number): void; // left press in Brush mode
  move(clientX: number, clientY: number): void; // the pointer, once per animation frame
  end(): void; // release, blur, Escape or unmount: closes any open stroke, safe to call at any time
  isOpen(): boolean;
  strokeRadiusWorld(): number | null; // the world radius fixed at stroke start, for the cursor (R22)
}

// R10: the spacing of stamps along the path, as a fraction of the world radius.
const SPACING_FRACTION = 0.25;

type Point3 = [number, number, number];

// What the press fixes: the brush as it was set when the button went down.
interface PressSettings {
  sizePx: number;
  hardness: number;
  strength: number;
  op: BrushStamp['op'];
}

interface OpenStroke extends PressSettings {
  radiusWorld: number;
  lastSample: Point3; // the last sample that hit the model
  sinceStamp: number; // distance travelled along the sampled path since the last stamp
  failed: boolean;
}

/**
 * The brush tool (mode R10, R15, R22): a press on the model begins an engine stroke, the pointer path is filled with stamps 0.25 x the
 * radius apart (measured along the path), and the release ends the stroke (one undo entry) and tells the app. The brush settings are read at
 * the press; the stroke is begun at the first sample that hits the model, where the world radius is fixed.
 */
export function createBrushStroke({ store, session, handle, onEdited, onError }: BrushStrokeDeps): BrushStroke {
  let press: PressSettings | null = null; // a button is down and no stroke has failed to begin
  let open: OpenStroke | null = null;

  const isReady = (): boolean => session.getSnapshot().phase === 'ready';

  const stamp = (stroke: OpenStroke, point: Point3): void => {
    const result: Result<void> = session.stamp({ point, radiusWorld: stroke.radiusWorld, hardness: stroke.hardness, strength: stroke.strength, op: stroke.op });
    if (result.ok) return;
    stroke.failed = true;
    onError(result.error);
  };

  const begin = (settings: PressSettings, hit: NonNullable<ReturnType<ViewportHandle['pickSurfacePoint']>>): void => {
    const begun = session.beginStroke();
    if (!begun.ok) {
      press = null;
      onError(begun.error);
      return;
    }
    const point: Point3 = [hit.point.x, hit.point.y, hit.point.z];
    open = { ...settings, radiusWorld: handle.worldRadiusAt(hit.point, settings.sizePx), lastSample: point, sinceStamp: 0, failed: false };
    stamp(open, point);
  };

  // Walks the segment from the last sample to `to`, placing a stamp each time the travelled distance reaches the spacing.
  const extend = (stroke: OpenStroke, to: Point3): void => {
    const [fx, fy, fz] = stroke.lastSample;
    const dx = to[0] - fx;
    const dy = to[1] - fy;
    const dz = to[2] - fz;
    const length = Math.hypot(dx, dy, dz);
    const spacing = stroke.radiusWorld * SPACING_FRACTION;
    stroke.lastSample = to;
    if (!(spacing > 1e-12)) return; // a radius of nothing has no spacing to keep
    let walked = 0;
    while (!stroke.failed && length - walked >= spacing - stroke.sinceStamp - 1e-9) {
      walked += spacing - stroke.sinceStamp;
      stroke.sinceStamp = 0;
      const t = walked / length;
      stamp(stroke, [fx + dx * t, fy + dy * t, fz + dz * t]);
    }
    stroke.sinceStamp += length - walked;
  };

  const sample = (clientX: number, clientY: number): void => {
    if (press === null || !isReady()) return;
    const hit = handle.pickSurfacePoint(clientX, clientY);
    if (hit === null) return;
    if (open === null) begin(press, hit);
    else if (!open.failed) extend(open, [hit.point.x, hit.point.y, hit.point.z]);
  };

  return {
    start(clientX, clientY) {
      if (open !== null || !isReady()) return;
      const { brush, operation } = store.getState();
      press = { sizePx: brush.sizePx, hardness: 1 - brush.softness, strength: brush.strength / 100, op: operation };
      sample(clientX, clientY);
    },
    move: sample,
    end() {
      press = null;
      if (open === null) return;
      open = null;
      session.endStroke();
      onEdited();
    },
    isOpen: () => open !== null,
    strokeRadiusWorld: () => open?.radiusWorld ?? null,
  };
}

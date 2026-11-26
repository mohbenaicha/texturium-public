import type { StoreApi } from 'zustand';
import type { BrushStamp, EngineError, Result } from '../../engine';
import type { ViewportHandle } from '../../../viewport';
import { MODE_AVAILABILITY } from '../modeAvailability';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';

interface BrushStrokeDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'getSnapshot' | 'beginStroke' | 'endStroke' | 'stamp'>;
  handle: Pick<ViewportHandle, 'pickSurfacePoint' | 'worldRadiusAt'>;
  onEdited: () => void; // after a closed stroke (the app autosaves)
  onError: (error: EngineError) => void;
}

interface BrushStroke {
  start(clientX: number, clientY: number): void; // left press in Brush mode
  move(clientX: number, clientY: number): boolean; // the pointer, once per animation frame; true when it placed a stamp
  buildUp(seconds: number): boolean; // a frame that placed no path stamp: one build-up stamp at the last point on the model (R10); true when placed
  end(): void; // release, blur, Escape or unmount: closes any open stroke, safe to call at any time
  isOpen(): boolean;
  strokeRadiusWorld(): number | null; // the world radius fixed at stroke start, for the cursor (R22)
}

// R10: the spacing of stamps along the path, as a fraction of the world radius. A path stamp stands for that much travel, so its
// exposure (engine R53) is the same number.
const SPACING_FRACTION = 0.25;
// R10: holding the button still counts as travel: HOLD_SECONDS_PER_RADIUS of hold are one radius of travel, and a frame counts for at
// most MAX_FRAME_SECONDS (a stalled tab does not stamp a whole second at once).
const HOLD_SECONDS_PER_RADIUS = 0.5;
const MAX_FRAME_SECONDS = 0.1;

type Point3 = [number, number, number];

// What the press fixes: the brush as it was set when the button went down.
interface PressSettings {
  sizePx: number;
  hardness: number;
  strength: number;
  maxAngleDeg: number;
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
 * the press; the stroke is begun at the first sample that hits the model, where the world radius is fixed. Every frame that placed no
 * path stamp adds a build-up stamp at the last point, so holding the brush in one place keeps painting (engine R53).
 */
export function createBrushStroke({ store, session, handle, onEdited, onError }: BrushStrokeDeps): BrushStroke {
  let press: PressSettings | null = null; // a button is down and no stroke has failed to begin
  let open: OpenStroke | null = null;

  const isReady = (): boolean => session.getSnapshot().phase === 'ready';

  const stamp = (stroke: OpenStroke, point: Point3, exposure: number): void => {
    const result: Result<void> = session.stamp({ point, radiusWorld: stroke.radiusWorld, hardness: stroke.hardness, strength: stroke.strength, maxAngleDeg: stroke.maxAngleDeg, exposure, op: stroke.op });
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
    stamp(open, point, SPACING_FRACTION); // a click leaves one dab, as a stamp of the path would
  };

  // Walks the segment from the last sample to `to`, placing a stamp each time the travelled distance reaches the spacing.
  // Returns whether it placed any.
  const extend = (stroke: OpenStroke, to: Point3): boolean => {
    const [fx, fy, fz] = stroke.lastSample;
    const dx = to[0] - fx;
    const dy = to[1] - fy;
    const dz = to[2] - fz;
    const length = Math.hypot(dx, dy, dz);
    const spacing = stroke.radiusWorld * SPACING_FRACTION;
    stroke.lastSample = to;
    if (!(spacing > 1e-12)) return false; // a radius of nothing has no spacing to keep
    let walked = 0;
    let placed = false;
    while (!stroke.failed && length - walked >= spacing - stroke.sinceStamp - 1e-9) {
      walked += spacing - stroke.sinceStamp;
      stroke.sinceStamp = 0;
      const t = walked / length;
      stamp(stroke, [fx + dx * t, fy + dy * t, fz + dz * t], SPACING_FRACTION);
      placed = true;
    }
    stroke.sinceStamp += length - walked;
    return placed;
  };

  const sample = (clientX: number, clientY: number): boolean => {
    if (press === null || !isReady()) return false;
    const hit = handle.pickSurfacePoint(clientX, clientY);
    if (hit === null) return false;
    if (open === null) {
      begin(press, hit);
      return open !== null;
    }
    return open.failed ? false : extend(open, [hit.point.x, hit.point.y, hit.point.z]);
  };

  const buildUp = (seconds: number): boolean => {
    if (open === null || open.failed || !isReady()) return false;
    const exposure = Math.min(Math.max(0, seconds), MAX_FRAME_SECONDS) / HOLD_SECONDS_PER_RADIUS;
    if (!(exposure > 0)) return false;
    stamp(open, open.lastSample, exposure);
    return true;
  };

  return {
    start(clientX, clientY) {
      if (open !== null || !isReady()) return;
      const { brush, operation, kind } = store.getState();
      const controls = MODE_AVAILABILITY[kind].brushControls;
      // mask-mode R5: a control that is off is fixed at its end: strength 100%, softness 0 (hardness 1).
      press = { sizePx: brush.sizePx, hardness: controls.softness ? 1 - brush.softness : 1, strength: controls.strength ? brush.strength / 100 : 1, maxAngleDeg: brush.maxAngleDeg, op: operation };
      sample(clientX, clientY);
    },
    move: sample,
    buildUp,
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

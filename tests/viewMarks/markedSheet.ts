// A small sheet to paint on: one view of a real rig camera, inside a canvas with a spare border, everything transparent (no model) unless a test says so.
import { Vector3 } from 'three';
import { describeMarkedViews } from '../../src/projection/engine/capture/describeMarkedViews';
import { createCandidate } from '../../src/projection/engine/rig/buildCandidates';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { paintViewMarks } from '../../src/viewMarks';

export const BACKGROUND = 0x303030;
export const CORE_ANGLES: Record<string, readonly [number, number]> = { front: [0, 0], right: [90, 0], back: [180, 0], left: [270, 0], top: [0, 90], bottom: [0, -90] };
export const CORE_ORDER = ['front', 'right', 'back', 'left', 'top', 'bottom'] as const;

// A core camera of a model at the origin; its square is 2 world units wide.
export function coreCamera(view: (typeof CORE_ORDER)[number]): RigCameraRecord {
  const [azimuth, elevation] = CORE_ANGLES[view]!;
  const candidate = createCandidate(new Vector3(0, 0, 0), 1, azimuth, elevation, view);
  return {
    id: `core-${CORE_ORDER.indexOf(view)}`,
    role: 'core',
    name: view,
    azimuthDeg: azimuth,
    elevationDeg: elevation,
    position: candidate.position.toArray(),
    target: [0, 0, 0],
    frustum: { left: -1, right: 1, bottom: -1, top: 1, near: 1, far: 5 },
  };
}

export interface SheetSetup {
  camera?: RigCameraRecord;
  side?: number; // the view's side in pixels
  margin?: number; // canvas border around the view
  viewHeight?: number; // for a view that is not square
  canvasSide?: number; // for a sheet much larger than the view
  gridStep?: number;
  model?: (pixels: Uint8ClampedArray, width: number) => void;
}

export function paintSheet({ camera = coreCamera('front'), side = 200, margin = 10, viewHeight = side, canvasSide, gridStep = 0, model }: SheetSetup = {}) {
  const width = canvasSide ?? side + 2 * margin;
  const pixels = new Uint8ClampedArray(width * width * 4);
  model?.(pixels, width);
  const full = { x: 0, y: 0, w: 1, h: 1 };
  const views = describeMarkedViews([camera], [{ cameraIndex: 0, content: { x: margin, y: margin, w: side, h: viewHeight }, cropRect: full, trimRect: full, window: full, squarePx: side }]);
  paintViewMarks(pixels, { width, height: width }, views, { background: BACKGROUND, gridStep });
  // `at` reads view coordinates.
  const at = (x: number, y: number): string => {
    const offset = ((y + margin) * width + (x + margin)) * 4;
    return `#${[0, 1, 2].map((channel) => pixels[offset + channel]!.toString(16).padStart(2, '0')).join('')}`;
  };
  return { pixels, width, at };
}

// An opaque grey model pixel at view coordinates, for a view placed with `margin` 10.
export function putModelPixel(pixels: Uint8ClampedArray, width: number, x: number, y: number, margin = 10): void {
  pixels.set([184, 184, 184, 255], ((y + margin) * width + (x + margin)) * 4);
}

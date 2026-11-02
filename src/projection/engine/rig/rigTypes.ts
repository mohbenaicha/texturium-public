import type { Vector3 } from 'three';

// One orthographic view of the model. Core views are the six layers; aux views are chosen by selectViews (R4, R5, R8).
export interface CandidateCamera {
  name: string;
  role: 'core' | 'aux';
  layerIndex?: number; // 0-5 = Front, Right, Back, Left, Top, Bottom (core only)
  azimuthDeg: number;
  elevationDeg: number;
  position: Vector3;
  target: Vector3;
  direction: Vector3; // unit vector from the model centre toward the camera
  right: Vector3;
  up: Vector3;
  half: number; // half-width of the square orthographic frustum
  near: number;
  far: number;
}

// Pixel bounds (y up) of everything visible in a square id render.
export interface PixelBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SelectionOptions {
  stopRule: 'goal' | 'count' | 'hunyuan';
  goalPct?: number;
  count?: number;
  minGainPct?: number;
  maxAux: number;
  extraCandidates: boolean;
  enabledCores?: number[]; // custom R10: the core views that have an image; their coverage is the baseline (all when absent)
  minAux?: number; // custom R10: at least this many aux views (10 for the aux sheet)
}

export const DEFAULT_SELECTION_OPTIONS: SelectionOptions = {
  stopRule: 'hunyuan',
  goalPct: 98,
  minGainPct: 0.5,
  maxAux: 30,
  extraCandidates: false,
};

export type SelectionStopReason = 'goal' | 'count' | 'cap' | 'exhausted' | 'no-gain' | 'min-gain';

export interface CurvePoint {
  label: string;
  count: number;
  coveragePct: number;
  gainPct: number;
}

// A camera as stored: CameraRecord (specs/projection/engine/data-model.md) without cropRect, which captureAtlas adds.
export interface RigCameraRecord {
  id: string;
  role: 'core' | 'aux';
  layerIndex?: number;
  name: string;
  azimuthDeg: number;
  elevationDeg: number;
  frustum: { left: number; right: number; bottom: number; top: number; near: number; far: number };
  position: [number, number, number];
  target: [number, number, number];
}

export interface SelectionRecord {
  options: SelectionOptions;
  auxCameraIds: string[]; // the required aux views, then the fill views (R50)
  requiredAuxCount: number; // how many of auxCameraIds are required; the rest are fill views
  baseCoveragePct: number;
  finalCoveragePct: number;
  stopReason: SelectionStopReason;
  candidateCount: number;
  idRenderSizePx: number;
}

export interface SelectionResult {
  selection: SelectionRecord;
  cameras: RigCameraRecord[]; // six core cameras in layer order, then the chosen aux cameras in pick order
  curve: CurvePoint[];
  diagnostics: { allCandidatesPct: number; baseAnyAnglePct: number; allAnyAnglePct: number };
}

export const ID_RENDER_SIZE_PX = 1536;

// Surface-area coverage must face the camera within 75 degrees (R6).
export const FACING_CUTOFF_DEGREES = 75;
export const MAX_AUX_VIEWS = 30; // R7 hard cap, whatever the caller passes

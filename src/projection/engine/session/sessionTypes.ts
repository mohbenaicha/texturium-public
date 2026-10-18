import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { EngineError } from '../errors';
import type { ProgressUpdate } from '../hooks';
import type { LayerValues } from '../weights/layerValues';

export type SessionPhase = 'loading' | 'ready' | 'rebuilding' | 'baking' | 'disposed';

// One 64x64 tile of one layer's brush map, as stored beside the set (data-model: BrushTileRecord).
export interface BrushTileRecord {
  layerIndex: number;
  tx: number;
  ty: number;
  size: 64;
  halfFloats: Uint16Array; // 64 x 64 half floats, row 0 is the bottom of the image
}

// The part of a stored projection set the engine reads (data-model: ProjectionSetRecord). The stored record has more fields.
export interface ProjectionSetRecord {
  id: string;
  atlas: AtlasRecord;
  cameras: CameraRecord[]; // core 0-5 in layer order, then aux
  layerValues: LayerValues;
}

// Immutable and cached: a new object only when a value changed (contracts: getSnapshot).
export interface SessionSnapshot {
  activeLayers: boolean[];
  layerValues: LayerValues;
  canUndo: boolean;
  canRedo: boolean;
  debugOn: boolean;
  memoryMiB: number;
  phase: SessionPhase;
}

// What leaves the session for the store (contracts: exportState).
export interface ExportedState {
  layerValues: LayerValues;
  changedBrushTiles: BrushTileRecord[];
}

export interface SessionEventMap {
  'state-changed': SessionSnapshot;
  progress: ProgressUpdate;
  error: EngineError;
}

export type SessionEventName = keyof SessionEventMap;

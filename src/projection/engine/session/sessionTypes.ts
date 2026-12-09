import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { EngineError } from '../errors';
import type { ProgressUpdate } from '../hooks';
import type { LayerValues } from '../weights/layerValues';
import type { SetKind } from './setPolicy';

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
  kind?: SetKind; // absent reads as 'albedo' (a set from before masks)
  palette?: ReadonlyArray<{ hex: string }>; // a mask set's colours, in label order (#RRGGBB); the upload snaps each tile pixel to one of them
  atlases: AtlasRecord[]; // one per image, in image order
  cameras: CameraRecord[]; // core 0-5 in layer order, then aux
  layerValues: LayerValues;
  maxAngleDeg?: number; // R55: 10 to 90; absent reads as 90 (a set from before the setting)
  blendRule?: 'level'; // R60: layer value and brush make one level (albedo sets); absent keeps the older rule, brush values mean what they did
}

// Immutable and cached: a new object only when a value changed (contracts: getSnapshot).
export interface SessionSnapshot {
  kind: SetKind;
  maxActiveLayers: number; // 6 for albedo, 1 for masks (the set kind policy)
  underlay: boolean; // the set has an albedo underlay in the GPU and an opacity control (false when the kind has none or the picture was refused)
  maskOpacity: number; // 0 to 1, 1 when a set is entered; display only
  maxAngleDeg: number; // R55: 10 to 90, the set's max projection angle
  activeLayers: boolean[];
  enabledLayers: boolean[]; // false: the layer's camera has no image in this set (custom R22); it cannot be changed or made active
  layerValues: LayerValues;
  canUndo: boolean;
  canRedo: boolean;
  debugOn: boolean;
  existingOn: boolean; // R57: the live view shows the start image or the existing labels at texels no layer reaches
  existingAvailable: boolean; // R57: there is a start image (albedo set) or existing labels (mask set) to show
  memoryMiB: number;
  phase: SessionPhase;
}

// What leaves the session for the store (contracts: exportState).
export interface ExportedState {
  layerValues: LayerValues;
  changedBrushTiles: BrushTileRecord[];
  maxAngleDeg?: number; // R55: present only when it changed since the last export, like the tiles
}

export interface SessionEventMap {
  'state-changed': SessionSnapshot;
  progress: ProgressUpdate;
  error: EngineError;
}

export type SessionEventName = keyof SessionEventMap;

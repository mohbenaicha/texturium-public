import type { RigCameraRecord } from '../rig/rigTypes';
import type { FractionRect } from './layout/layoutTypes';

// Normalised rectangle, origin at the top-left of the atlas (data-model.md).
export type CropRect = FractionRect;

export interface CameraRecord extends RigCameraRecord {
  cropRect: CropRect; // where the trimmed snapshot sits in the atlas, fractions of the atlas
  trimRect: FractionRect; // the silhouette bounds, grown, inside the camera's square frustum, fractions of the square (R4)
}

export interface AtlasRecord {
  sizePx: number;
  cameraIds: string[]; // core 0-5 in layer order, then the kept aux
  squarePx: number[]; // per camera, the side its full square frustum has at the scale of its tile (N_i, n_a)
  layout: 'trimmed' | 'square';
  shrinkShare: number;
  droppedAuxIds: string[]; // aux views that did not fit, in the order they were given up
}

export interface CapturedAtlas {
  png: Blob;
  atlas: AtlasRecord;
  cameras: CameraRecord[];
}

export interface ReturnedImageRecord {
  blobKey: string;
  sha256: string;
  width: number;
  height: number;
  mime: string;
}

// Snapshots are drawn on this uniform opaque grey (data-model.md, CapturedAtlas).
export const SNAPSHOT_BACKGROUND = 0x303030;

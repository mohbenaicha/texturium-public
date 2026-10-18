import type { RigCameraRecord } from '../rig/rigTypes';

// Normalised rectangle, origin at the top-left of the atlas (data-model.md).
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelSquare {
  x: number;
  y: number;
  size: number;
}

export interface CameraRecord extends RigCameraRecord {
  cropRect: CropRect;
}

export interface AtlasRecord {
  sizePx: number;
  cameraIds: string[]; // core 0-5 in layer order, then aux
  tilePx: { core: number[]; aux: number };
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

// One camera's place in the atlas (R49). `tile` is the full square; `content` is the tile shrunk by the gap.
export interface TilePlacement {
  cameraIndex: number; // 0-5 core in layer order, then aux in pick order
  tile: PixelSquare;
  content: PixelSquare;
  cropRect: CropRect;
}

export interface AtlasLayout {
  tiles: TilePlacement[];
  auxTilePx: number;
}

// Snapshots are drawn on this uniform opaque grey (data-model.md, CapturedAtlas).
export const SNAPSHOT_BACKGROUND = 0x303030;

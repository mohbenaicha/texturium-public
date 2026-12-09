import type { Scene } from 'three';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { CanvasSize, FractionRect } from './layout/layoutTypes';

// Normalised rectangle, origin at the top-left of the atlas (data-model.md).
export type CropRect = FractionRect;

export interface CameraRecord extends RigCameraRecord {
  cropRect: CropRect; // where the trimmed snapshot sits in its image, fractions of that image
  trimRect: FractionRect; // the silhouette bounds, grown, inside the camera's square frustum, fractions of the square (R4)
  imageIndex: number | null; // custom R21: which image holds this camera's tile (index into the set's atlases and images); null: no image, the camera is unassigned (R22)
}

export interface AtlasRecord {
  canvas: CanvasSize; // the snapshot canvas the layout was made on (square for the standard atlas)
  kind: 'core' | 'aux'; // 'aux': a custom sheet holding only auxiliary views
  cameraIds: string[]; // the cameras placed on this image, in placement order (the standard atlas: core 0-5 in layer order, then the kept aux)
  squarePx: number[]; // per placed camera, the side its full square frustum has at the scale of its tile (N_i, n_a)
  layout: 'trimmed' | 'square';
  shrinkShare: number;
  droppedAuxIds: string[]; // aux views that did not fit, in the order they were given up
}

// The long side of an atlas canvas: the standard atlas's side, a custom sheet's longer side.
export const atlasSidePx = (atlas: AtlasRecord): number => Math.max(atlas.canvas.width, atlas.canvas.height);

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

// mask-generation R4: the background of a mask run's atlas, far from black and white (the palette's two greys); mask-mode R10 classes pixels near it as "none".
export const MASK_ATLAS_BACKGROUND = 0x808080;

// R10: what the tiles show. One render has exactly one style: `grey` (untextured, lit), `wireframe` (grey with the triangle edges), `depth` (white near,
// black far, scaled to the model's range in that view), `depth-wireframe`, `outlines` (grey with silhouette and crease lines), `albedo` (mask-generation
// R4: the model drawn unlit with this image through its UVs) or `look` (the caller's own scene).
export type SnapshotStyle =
  | { kind: 'grey' | 'wireframe' | 'depth' | 'depth-wireframe' | 'outlines' }
  | { kind: 'albedo'; image: ImageBitmap }
  | { kind: 'look'; look: SnapshotLook };

// R10: what a caller may change in the snapshots: the style, and what decorates any style. `tileBorder` draws a white border around every tile.
// `viewMarks` (off by default) paints the orientation marks of snapshot-orientation on the core views; a `look` must then leave the background empty.
export interface SnapshotOptions {
  style?: SnapshotStyle; // grey when omitted
  viewMarks?: boolean;
  background?: number; // the colour the tiles are drawn on (0xRRGGBB); SNAPSHOT_BACKGROUND when omitted
  tileBorder?: boolean;
}

// R10: a scene the snapshots draw instead of the grey render. `enter` is called once before the first tile and the function it returns once after the last
// (also on a cancel or an error), so a caller can hide what must not be in the picture, such as a grid or a background.
export interface SnapshotLook {
  scene: Scene;
  enter(): () => void;
}

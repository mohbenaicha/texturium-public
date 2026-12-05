// Engine R10: what one render style gives the snapshot renderer. The renderer owns the target, the tiles and the readback.
import type { Material, Scene, WebGLRenderer } from 'three';
import type { RigCameraRecord } from '../../rig/rigTypes';
import type { TilePlacement } from '../layout/layoutTypes';

export interface SnapshotFrame {
  cameras: RigCameraRecord[];
  placements: TilePlacement[];
  pixels: Uint8ClampedArray; // the top-down canvas, drawn into in place
  width: number;
  height: number;
}

export interface TileStyle {
  scene: Scene;
  enter?(): () => void; // before the first tile; the result after the last, also on a cancel or an error
  prepareTile?(record: RigCameraRecord): void; // before each tile is drawn
  paintOver?(renderer: WebGLRenderer, frame: SnapshotFrame): void; // on the finished pixels, before the view marks; uses nothing `dispose` frees
  dispose(): void;
}

// A style that draws the model itself, so a decorator can change its surface.
export interface MeshStyle extends TileStyle {
  surface: Material;
}

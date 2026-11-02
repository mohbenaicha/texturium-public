import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { ImageSize } from './imageSource';

// The square side (N_i or n_a) the camera's tile was laid out at on its image, from that image's atlas. Throws for a camera that
// has no image or is missing from its atlas: the stored record is checked when it is read, so this is a corrupt-record guard.
export function readTileSquarePx(camera: CameraRecord, atlases: readonly AtlasRecord[]): number {
  const atlas = camera.imageIndex === null ? undefined : atlases[camera.imageIndex];
  const place = atlas?.cameraIds.indexOf(camera.id) ?? -1;
  if (!atlas || place < 0) throw new Error(`Camera ${camera.id} is not placed on an image of this set.`);
  return atlas.squarePx[place]!;
}

// How many returned pixels there are per canvas pixel on the camera's image.
export function readReturnedScale(camera: CameraRecord, atlases: readonly AtlasRecord[], sizes: readonly ImageSize[]): number {
  return sizes[camera.imageIndex!]!.width / atlases[camera.imageIndex!]!.canvas.width;
}

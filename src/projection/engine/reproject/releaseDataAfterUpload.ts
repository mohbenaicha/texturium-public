import type { DataArrayTexture } from 'three';

// three.js keeps a data texture's pixels in memory for as long as the texture lives. These textures are rebuilt from the set
// on a lost context (R38), so once the GPU has its copy the CPU one is dead weight: drop it right after the first upload.
export function releaseDataAfterUpload(texture: DataArrayTexture): void {
  texture.onUpdate = () => {
    (texture.image as { data: unknown }).data = null;
  };
}

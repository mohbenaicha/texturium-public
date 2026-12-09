import { LinearFilter, SRGBColorSpace, Texture } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';

// mask-mode R9: the albedo picture shown under the masks. One texture of at most 8192 x 8192 (256 MiB, the largest bake), sampled in UV by the live blend.
export const MAX_UNDERLAY_SIDE_PX = 8192;
export const UNDERLAY_LEDGER_NAME = 'mask underlay';

/** The texture for the picture, or null when it is too large for the engine or the GPU (then the opacity control stays off). */
export function createUnderlayTexture(bitmap: ImageBitmap, maxTextureSize: number): Texture | null {
  const limit = Math.min(MAX_UNDERLAY_SIDE_PX, maxTextureSize);
  if (bitmap.width > limit || bitmap.height > limit) return null;
  const texture = new Texture(bitmap as unknown as TexImageSource);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false; // an ImageBitmap is not flipped on upload; a glTF's v runs down the picture, as the viewport's own pictures do
  texture.needsUpdate = true;
  return texture;
}

export function trackUnderlay(ledger: AllocationLedger, bitmap: Pick<ImageBitmap, 'width' | 'height'>): void {
  ledger.track(UNDERLAY_LEDGER_NAME, { width: bitmap.width, height: bitmap.height, format: 'RGBA8' });
}

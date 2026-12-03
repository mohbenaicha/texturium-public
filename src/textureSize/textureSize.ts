// Projects R18: the one texture size of a project. Every texture map the app makes for it has this side.
export const TEXTURE_SIZES = [512, 1024, 2048, 4096, 8192] as const;

export type TextureSize = (typeof TEXTURE_SIZES)[number];

export const DEFAULT_TEXTURE_SIZE: TextureSize = 2048;

/** The size a project is baked at: the saved one, or the default for a record that has none. */
export const readTextureSizeOf = (project: { textureSizePx?: TextureSize } | null | undefined): TextureSize => project?.textureSizePx ?? DEFAULT_TEXTURE_SIZE;

/** The sizes this device can make. */
export const listTextureSizes = (maxTextureSize: number): TextureSize[] => TEXTURE_SIZES.filter((size) => size <= maxTextureSize);

/** What to warn about before a size is chosen, or null for a size that needs no warning. */
export function describeTextureSizeRisk(size: TextureSize): string | null {
  if (size >= 8192) return 'Risk: 8K textures use a lot of memory. Baking may be very slow, fail or crash the tab.';
  if (size >= 4096) return '4K textures use more memory and bake more slowly.';
  return null;
}

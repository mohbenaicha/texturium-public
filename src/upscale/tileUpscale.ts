/** Upscale R6: the model sees tiles of this side, of which a border of PAD_PX is thrown away after it ran. */
export const TILE_PX = 256;
export const PAD_PX = 16;
export const CORE_PX = TILE_PX - 2 * PAD_PX;
export const UPSCALE_FACTOR = 2;

/** The part of the source image one tile is responsible for. */
export interface TileRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function listTiles(width: number, height: number): TileRect[] {
  const tiles: TileRect[] = [];
  for (let top = 0; top < height; top += CORE_PX) {
    for (let left = 0; left < width; left += CORE_PX) tiles.push({ left, top, width: Math.min(CORE_PX, width - left), height: Math.min(CORE_PX, height - top) });
  }
  return tiles;
}

/** Writes the model's input for a tile: planar RGB from 0 to 1, TILE_PX square, the edge pixels of the image repeating beyond it. */
export function fillTileInput(rgba: Uint8ClampedArray, width: number, height: number, rect: TileRect, input: Float32Array): void {
  const plane = TILE_PX * TILE_PX;
  for (let y = 0; y < TILE_PX; y += 1) {
    const row = Math.min(Math.max(rect.top - PAD_PX + y, 0), height - 1) * width;
    for (let x = 0; x < TILE_PX; x += 1) {
      const from = (row + Math.min(Math.max(rect.left - PAD_PX + x, 0), width - 1)) * 4;
      const to = y * TILE_PX + x;
      input[to] = rgba[from]! / 255;
      input[plane + to] = rgba[from + 1]! / 255;
      input[2 * plane + to] = rgba[from + 2]! / 255;
    }
  }
}

/** The opaque RGBA pixels of a tile's core, at twice its size, cut out of the model's planar output. */
export function readTileCore(output: Float32Array, rect: TileRect): Uint8ClampedArray<ArrayBuffer> {
  const side = TILE_PX * UPSCALE_FACTOR;
  const plane = side * side;
  const pad = PAD_PX * UPSCALE_FACTOR;
  const width = rect.width * UPSCALE_FACTOR;
  const height = rect.height * UPSCALE_FACTOR;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y + pad) * side + x + pad;
      const to = (y * width + x) * 4;
      rgba[to] = output[from]! * 255;
      rgba[to + 1] = output[plane + from]! * 255;
      rgba[to + 2] = output[2 * plane + from]! * 255;
      rgba[to + 3] = 255;
    }
  }
  return rgba;
}

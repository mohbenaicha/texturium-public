import type { RunError } from '../generateStore';
import type { Result } from '../providers/providerTypes';
import { findLitIslands } from './findLitIslands';
import { isUvInsidePicture } from './isUvInsidePicture';
import { NO_BAKED_AREA, UV_OUTSIDE_PICTURE, type PixelPicture, type UvMesh } from './uprightTypes';

/** What the image model sees: the lit islands where they are in the albedo, black elsewhere. */
export interface LayoutSheet {
  picture: PixelPicture; // the albedo's side
  islandIds: readonly number[]; // the islands drawn; the others stay flat
}

const refuse = (message: string): Result<never, RunError> => ({ ok: false, error: { category: 'validation', retryable: false, message } });

/**
 * normal-map R15, R21: copies every lit island's texels (grown by 3 px) to the same place on a black picture; nothing is turned, moved or scaled.
 * Refuses, before any call is made, a layout outside the picture and a model with no baked island.
 */
export function buildLayoutSheet(source: PixelPicture, mesh: UvMesh): Result<LayoutSheet, RunError> {
  const side = source.side;
  if (!isUvInsidePicture(mesh)) return refuse(UV_OUTSIDE_PICTURE);
  const islands = findLitIslands(source, mesh);
  if (islands.length === 0) return refuse(NO_BAKED_AREA);

  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  for (const { area } of islands) {
    for (let my = 0; my < area.height; my += 1) {
      const y = area.minY + my;
      if (y < 0 || y >= side) continue;
      for (let mx = 0; mx < area.width; mx += 1) {
        const x = area.minX + mx;
        if (x < 0 || x >= side || area.mask[my * area.width + mx] === 0) continue;
        const o = (y * side + x) * 4;
        rgba[o] = source.rgba[o]!;
        rgba[o + 1] = source.rgba[o + 1]!;
        rgba[o + 2] = source.rgba[o + 2]!;
      }
    }
  }
  return { ok: true, value: { picture: { side, rgba }, islandIds: islands.map((island) => island.index) } };
}

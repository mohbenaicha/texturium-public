import { DEFAULT_PARAMS } from '../../normalRecipe/reauthorParams';
import type { RunError } from '../generateStore';
import { buildOwnerMap } from './height/buildOwnerMap';
import { keepIslandHeight } from './height/keepIslandHeight';
import { readSheetHeight } from './height/readSheetHeight';
import { smoothHeight } from './height/smoothHeight';
import { reauthorFromHeight } from './reauthor/reauthorFromHeight';
import type { Result } from '../providers/providerTypes';
import { buildLayoutSheet, type LayoutSheet } from './buildLayoutSheet';
import type { PixelPicture, UvMesh } from './uprightTypes';

export type NormalWorkRequest =
  | { kind: 'prepare'; source: PixelPicture; mesh: UvMesh }
  | { kind: 'finish'; height: PixelPicture; sheet: LayoutSheet; mesh: UvMesh };
export type NormalWorkResponse =
  | { kind: 'prepare'; result: Result<LayoutSheet, RunError> }
  | { kind: 'finish'; baseHeight: PixelPicture; normal: PixelPicture }; // normal-height-edit R12: the height as stored and the normal made from it at DEFAULT_PARAMS

/** normal-map R20, normal-height-edit R12: what the worker does for one request; a pure function of the request, so the worker and the tests share it. */
export function handleNormalWork(request: NormalWorkRequest): NormalWorkResponse {
  if (request.kind === 'prepare') return { kind: 'prepare', result: buildLayoutSheet(request.source, request.mesh) };
  const { side } = request.sheet.picture;
  const owner = buildOwnerMap(request.mesh, side);
  const baseHeight = keepIslandHeight(readSheetHeight(request.height), request.sheet.islandIds, owner, side);
  return { kind: 'finish', baseHeight, normal: reauthorFromHeight(smoothHeight(baseHeight, owner), request.mesh, DEFAULT_PARAMS) };
}

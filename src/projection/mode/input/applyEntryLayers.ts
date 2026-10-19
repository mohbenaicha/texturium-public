import type { StoreApi } from 'zustand';
import type { Result } from '../../engine';
import type { ModeSession } from '../modeSession';
import { LAYER_COUNT, type ModeState } from '../modeStore';
import { pickClosestLayer, type Direction } from './pickClosestLayer';

export interface EntryLayersDeps {
  store: StoreApi<ModeState>;
  session: Pick<ModeSession, 'setLayerActive'>;
  orbitViewDirection: Direction;
  viewDirections: readonly Direction[];
}

/**
 * R27: when a set is entered, only the layer closest to the orbit camera is active. The step runs once and listens to nothing, so
 * orbiting afterwards changes no flag. All six flags are pushed to the session; the first failure is returned.
 */
export function applyEntryLayers({ store, session, orbitViewDirection, viewDirections }: EntryLayersDeps): Result<void> {
  const closest = pickClosestLayer(orbitViewDirection, viewDirections);
  const flags = Array.from({ length: LAYER_COUNT }, (_, layer) => layer === closest);
  store.getState().enterSet(flags);
  const results = flags.map((active, layer) => session.setLayerActive(layer, active));
  return results.find((result) => !result.ok) ?? { ok: true, value: undefined };
}

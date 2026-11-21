import type { StoreApi } from 'zustand';
import type { Result } from '../../engine';
import type { SetKind } from '../../engine';
import type { ModeSession } from '../modeSession';
import { LAYER_COUNT, type ModeState } from '../modeStore';
import { rankClosestLayers, type Direction } from './pickClosestLayer';

interface EntryLayersDeps {
  store: StoreApi<ModeState>;
  session: Pick<ModeSession, 'setLayerActive'>;
  orbitViewDirection: Direction;
  viewDirections: readonly Direction[];
  enabledLayers?: readonly boolean[]; // custom R22: false for a layer whose camera has no image; all true when omitted
  kind?: SetKind; // the kind of the set being entered (mask-mode R1); albedo when omitted
}

/**
 * R27: when a set is entered, only the layer closest to the orbit camera is active (among the layers that have an image, custom R22).
 * The step runs once and listens to nothing, so orbiting afterwards changes no flag. The flags of the layers that have an image are
 * pushed to the session (it refuses the others); the first failure is returned.
 */
export function applyEntryLayers({ store, session, orbitViewDirection, viewDirections, enabledLayers, kind }: EntryLayersDeps): Result<void> {
  const isEnabled = (layer: number): boolean => enabledLayers?.[layer] !== false;
  const closest = rankClosestLayers(orbitViewDirection, viewDirections).find(isEnabled) ?? null;
  const flags = Array.from({ length: LAYER_COUNT }, (_, layer) => layer === closest);
  store.getState().enterSet(flags, kind);
  const results = flags.flatMap((active, layer) => (isEnabled(layer) ? [session.setLayerActive(layer, active)] : []));
  return results.find((result) => !result.ok) ?? { ok: true, value: undefined };
}

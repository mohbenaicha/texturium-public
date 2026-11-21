import type { StoreApi } from 'zustand';
import type { Result } from '../../engine';
import { MODE_AVAILABILITY } from '../modeAvailability';
import type { ModeSession } from '../modeSession';
import { LAYER_COUNT, type ModeState } from '../modeStore';

// R17, R19: the one way a layer is switched on or off. Keys 1-6, projection rows and badges all come here. The session is asked first and the store
// flips only when it accepts, so the two never disagree (while the engine rebuilds it refuses).
export function toggleLayerActive(store: Pick<StoreApi<ModeState>, 'getState'>,session: Pick<ModeSession, 'setLayerActive'>, layer: number): Result<void> {
  if (!Number.isInteger(layer) || layer < 0 || layer >= LAYER_COUNT) {
    return { ok: false, error: { code: 'internal', message: `There is no layer ${layer}.` } };
  }
  const { activeLayers, kind } = store.getState();
  const oneActive = MODE_AVAILABILITY[kind].maxActiveLayers === 1; // mask-mode R2: a press always means "this one", so it is never switched off
  const result = session.setLayerActive(layer, oneActive || activeLayers[layer] !== true);
  if (result.ok) store.getState().toggleLayerActive(layer); // the store follows the session: a refused change leaves both as they were
  return result;
}

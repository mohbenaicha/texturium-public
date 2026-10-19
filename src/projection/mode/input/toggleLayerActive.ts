import type { StoreApi } from 'zustand';
import type { Result } from '../../engine';
import type { ModeSession } from '../modeSession';
import { LAYER_COUNT, type ModeState } from '../modeStore';

// R17, R19: the one way a layer is switched on or off. Keys 1-6, projection rows and badges all come here, so the store and the session never disagree.
export function toggleLayerActive(store: Pick<StoreApi<ModeState>, 'getState'>,session: Pick<ModeSession, 'setLayerActive'>, layer: number): Result<void> {
  if (!Number.isInteger(layer) || layer < 0 || layer >= LAYER_COUNT) {
    return { ok: false, error: { code: 'internal', message: `There is no layer ${layer}.` } };
  }
  store.getState().toggleLayerActive(layer);
  return session.setLayerActive(layer, store.getState().activeLayers[layer] === true);
}

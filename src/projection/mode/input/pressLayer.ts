import type { StoreApi } from 'zustand';
import type { Result } from '../../engine';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';
import { toggleLayerActive } from './toggleLayerActive';

// R16, R17, R19: what one press of a key 1-6, one click on a badge and one click on a row all do: switch the layer on or off at once and ask for
// one flash of its coverage. A change the session refuses neither switches nor flashes. The view carries the flash out (it holds the viewport).
export function pressLayer(store: Pick<StoreApi<ModeState>, 'getState'>, session: Pick<ModeSession, 'setLayerActive'>, layer: number): Result<void> {
  const result = toggleLayerActive(store, session, layer);
  if (result.ok) store.getState().requestFlash(layer);
  return result;
}

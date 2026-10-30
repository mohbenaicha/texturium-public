import { useEffect, useMemo } from 'react';
import type { StoreApi } from 'zustand';
import { createLayerClickGate } from '../input/createLayerClickGate';
import { toggleLayerActive } from '../input/toggleLayerActive';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';

// R19: the click handler for a layer's row or badge. A single click switches the layer, a double click asks for its flash instead.
export function useLayerClickGate(store: StoreApi<ModeState>, session: Pick<ModeSession, 'setLayerActive'>): (layer: number) => void {
  const gate = useMemo(
    () =>
      createLayerClickGate({
        onSingle: (layer) => void toggleLayerActive(store, session, layer),
        onDouble: (layer) => store.getState().requestFlash(layer),
      }),
    [store, session],
  );
  useEffect(() => () => gate.dispose(), [gate]);
  return gate.click;
}

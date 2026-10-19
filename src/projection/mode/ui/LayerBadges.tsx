import type { StoreApi } from 'zustand';
import { toggleLayerActive } from '../input/toggleLayerActive';
import { LAYER_NAMES } from '../layerNames';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { useModeSelector } from './useModeSelector';
import './LayerBadges.css';

export interface LayerBadgesProps {
  session: Pick<ModeSession, 'getSnapshot' | 'on' | 'setLayerActive'>;
  store?: StoreApi<ModeState>;
  disabled?: boolean;
}

// R19: badges 1-6 over the viewport. A badge is pressed while its layer is active and a click switches the layer.
export function LayerBadges({ session, store = modeStore, disabled = false }: LayerBadgesProps): React.JSX.Element {
  const active = useModeSelector(store, (state) => state.activeLayers);
  const phase = useSessionSnapshot(session).phase;
  const off = disabled || phase !== 'ready';
  return (
    <div className="layer-badges">
      {LAYER_NAMES.map((name, layer) => (
        <button
          key={name}
          type="button"
          className="layer-badges__badge"
          aria-label={`${layer + 1} ${name}`}
          aria-pressed={active[layer] === true}
          disabled={off}
          onClick={() => toggleLayerActive(store, session, layer)}
        >
          {layer + 1}
        </button>
      ))}
    </div>
  );
}

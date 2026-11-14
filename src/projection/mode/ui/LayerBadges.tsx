import { Fragment } from 'react';
import type { StoreApi } from 'zustand';
import { Tooltip } from '../../../ui-kit';
import { LAYER_NAMES } from '../layerNames';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { NO_IMAGE_HINT } from './LayerRow';
import { useLayerClickGate } from './useLayerClickGate';
import { useModeSelector } from './useModeSelector';
import './LayerBadges.css';

interface LayerBadgesProps {
  session: Pick<ModeSession, 'getSnapshot' | 'on' | 'setLayerActive'>;
  store?: StoreApi<ModeState>;
  disabled?: boolean;
}

// R19: badges 1-6 over the viewport. A badge is pressed while its layer is active; a single click switches the layer and a double click flashes it.
export function LayerBadges({ session, store = modeStore, disabled = false }: LayerBadgesProps): React.JSX.Element {
  const active = useModeSelector(store, (state) => state.activeLayers);
  const { phase, enabledLayers } = useSessionSnapshot(session);
  const off = disabled || phase !== 'ready';
  const clickLayer = useLayerClickGate(store, session);
  return (
    <div className="layer-badges">
      {LAYER_NAMES.map((name, layer) => {
        const noImage = enabledLayers[layer] === false;
        const badge = (
          <button
            type="button"
            className="layer-badges__badge"
            aria-label={`${layer + 1} ${name}`}
            aria-pressed={active[layer] === true}
            disabled={off || noImage}
            onClick={() => clickLayer(layer)}
          >
            {layer + 1}
          </button>
        );
        return noImage ? <Tooltip key={name} heading={`${layer + 1} ${name}`} text={NO_IMAGE_HINT}><span className="layer-badges__tip">{badge}</span></Tooltip> : <Fragment key={name}>{badge}</Fragment>;
      })}
    </div>
  );
}

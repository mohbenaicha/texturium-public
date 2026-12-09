import { Fragment } from 'react';
import type { StoreApi } from 'zustand';
import { Tooltip } from '../../../ui-kit';
import type { ViewportHandle } from '../../../viewport';
import { nearestLayers } from '../input/nearestLayers';
import type { Direction } from '../input/pickClosestLayer';
import { pressLayer } from '../input/pressLayer';
import { LAYER_NAMES } from '../layerNames';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { NO_IMAGE_HINT } from './noImageHint';
import { useCameraDirection } from './useCameraDirection';
import { useModeSelector } from './useModeSelector';
import './LayerBadges.css';

interface LayerBadgesProps {
  session: Pick<ModeSession, 'getSnapshot' | 'on' | 'setLayerActive'>;
  handle: Pick<ViewportHandle, 'onCameraChange'>;
  viewDirections: readonly Direction[]; // the six core cameras, in layer order
  names?: readonly (string | undefined)[]; // the cameras' names in the set (custom-cameras R24); canonical where left out
  store?: StoreApi<ModeState>;
  disabled?: boolean;
}

/**
 * R18, R19: the one set of badges 1-6 over the viewport. A badge is filled while its layer is active and outlined in gold while its camera is one of
 * the three nearest to the viewport camera; the two are independent. One click switches the layer and flashes it once.
 */
export function LayerBadges({ session, handle, viewDirections, names, store = modeStore, disabled = false }: LayerBadgesProps): React.JSX.Element {
  const active = useModeSelector(store, (state) => state.activeLayers);
  const { phase, enabledLayers } = useSessionSnapshot(session);
  const cameraDirection = useCameraDirection(handle);
  const near = nearestLayers({ orbitViewDirection: cameraDirection, viewDirections, enabledLayers });
  const off = disabled || phase !== 'ready';
  return (
    <div className="layer-badges" data-tutorial="layer-badges">
      {LAYER_NAMES.map((canonical, layer) => {
        const name = names?.[layer] ?? canonical;
        const noImage = enabledLayers[layer] === false;
        const badge = (
          <button
            type="button"
            className="layer-badges__badge"
            aria-label={`${layer + 1} ${name}`}
            aria-pressed={active[layer] === true}
            data-near={near[layer] === true ? 'true' : undefined}
            disabled={off || noImage}
            onClick={() => void pressLayer(store, session, layer)}
          >
            {layer + 1}
          </button>
        );
        return noImage ? <Tooltip key={canonical} heading={`${layer + 1} ${name}`} text={NO_IMAGE_HINT}><span className="layer-badges__tip">{badge}</span></Tooltip> : <Fragment key={canonical}>{badge}</Fragment>;
      })}
    </div>
  );
}

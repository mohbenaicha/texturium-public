import type { StoreApi } from 'zustand';
import type { Direction } from '../input/pickClosestLayer';
import { pressLayer } from '../input/pressLayer';
import { LAYER_NAMES } from '../layerNames';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { LayerCard } from './LayerCard';
import { useModeSelector } from './useModeSelector';
import { useWeightPreview } from './useWeightPreview';
import './ProjectionsTab.css';

// What the engine session cannot tell mode about a core layer; the app reads it from the set's camera and image records.
export interface LayerViewSnapshot {
  pictureUrl: string | null; // the layer's picture (the square the layer projects from), once the app has made it
  viewDirection: Direction; // the way that camera looks: target minus position
  name?: string; // the camera's name in the set (custom-cameras R24); the canonical name of the layer when left out
}

interface ProjectionsTabProps {
  session: Pick<ModeSession, 'getSnapshot' | 'on' | 'setLayerActive' | 'weightRevision' | 'layerWeightPreview'>;
  store?: StoreApi<ModeState>;
  layers: readonly LayerViewSnapshot[];
}

// R4, R19, R36, R37: the left panel tab of projection mode: one picture card per layer that has an image, two to a row. A click switches
// the layer and flashes it; resting on a card lays that layer's weight picture over it (made on request only).
export function ProjectionsTab({ session, store = modeStore, layers }: ProjectionsTabProps): React.JSX.Element {
  const active = useModeSelector(store, (state) => state.activeLayers);
  const snapshot = useSessionSnapshot(session);
  const previews = useWeightPreview(session);
  return (
    <div className="projections-tab" data-tutorial="layer-cards">
      <ul className="projections-tab__grid">
        {LAYER_NAMES.map((canonical, layer) =>
          snapshot.enabledLayers[layer] === false ? null : (
            <li key={canonical}>
              <LayerCard
                layer={layer}
                name={layers[layer]?.name ?? canonical}
                pictureUrl={layers[layer]?.pictureUrl ?? null}
                active={active[layer] === true}
                disabled={snapshot.phase !== 'ready'}
                weights={previews.shown.get(layer)}
                onPress={() => void pressLayer(store, session, layer)}
                onRest={() => previews.hover(layer)}
                onLeave={() => previews.leave(layer)}
              />
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

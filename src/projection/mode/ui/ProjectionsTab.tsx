import { useState } from 'react';
import type { StoreApi } from 'zustand';
import { Disclosure } from '../../../ui-kit';
import type { Direction } from '../input/pickClosestLayer';
import { LAYER_NAMES } from '../layerNames';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { LayerRow } from './LayerRow';
import { useLayerClickGate } from './useLayerClickGate';
import { useModeSelector } from './useModeSelector';
import './ProjectionsTab.css';

// What the engine session cannot tell mode about a core layer; the app reads it from the set's camera and image records.
export interface LayerViewSnapshot {
  thumbnailUrl: string | null;
  viewDirection: Direction; // the way that camera looks: target minus position
}

interface ProjectionsTabProps {
  session: Pick<ModeSession, 'getSnapshot' | 'on' | 'setLayerActive'>;
  store?: StoreApi<ModeState>;
  layers: readonly LayerViewSnapshot[];
  auxCount: number;
}

// R4, R19: the left panel tab of projection mode: the six core layers and, collapsed, a note about the auxiliary views.
export function ProjectionsTab({ session, store = modeStore, layers, auxCount }: ProjectionsTabProps): React.JSX.Element {
  const active = useModeSelector(store, (state) => state.activeLayers);
  const snapshot = useSessionSnapshot(session);
  const [auxOpen, setAuxOpen] = useState(false);
  const clickLayer = useLayerClickGate(store, session);
  return (
    <div className="projections-tab">
      <ul className="projections-tab__rows">
        {LAYER_NAMES.map((name, layer) => (
          <LayerRow
            key={name}
            layer={layer}
            name={name}
            thumbnailUrl={layers[layer]?.thumbnailUrl ?? null}
            active={active[layer] === true}
            value={snapshot.layerValues.v[layer] ?? 0.5}
            disabled={snapshot.phase !== 'ready'}
            unassigned={snapshot.enabledLayers[layer] === false}
            onToggle={() => clickLayer(layer)}
          />
        ))}
      </ul>
      {auxCount > 0 && (
        <Disclosure title={`Auxiliary views (${auxCount}, not editable)`} open={auxOpen} onOpenChange={setAuxOpen}>
          <p className="projections-tab__note">These views fill gaps the six main views cannot see. They cannot be edited.</p>
        </Disclosure>
      )}
    </div>
  );
}

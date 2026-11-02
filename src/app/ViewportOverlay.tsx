import { useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import type { LoadedModel } from '../projection/engine';
import { ProjectionModeView } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import { LoadingOverlay } from '../ui-kit';
import { ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { describeViewportBusy } from './describeViewportBusy';
import { SetupOverlayHost } from './generate/SetupOverlayHost';
import type { SetLayerViews } from './host/describeSetLayers';
import { HostMessage } from './host/HostMessage';
import type { ProjectionHost } from './host/useProjectionHost';
import { useViewportSettings } from './useViewportSettings';
import { ViewportStats } from './ViewportStats';

interface ViewportOverlayProps {
  viewport: Viewport;
  store: ProjectStore;
  host: ProjectionHost;
  layerViews: SetLayerViews | null; // the open set's layers; null while no set is open
  inputLocked: boolean; // the project list is opening
  modelLoading: boolean; // the project's model is being read or shown
  triangleCount: number | null; // the shown model's counts; null while there is none
  vertexCount: number | null;
  engineModel: LoadedModel | null; // the model the setup overlay takes its snapshots of; null while there is none
  setupOpen: boolean; // the custom generation setup overlay is shown (custom R2)
  onSetupClose: () => void;
}

// What is drawn over the viewport: the corner with the gear popover and the model's counts, the projection tools of the open set, the leave-failure message and, while something is loading (the model, UVs or a projection set being built), the loading overlay.
export function ViewportOverlay({ viewport, store, host, layerViews, inputLocked, modelLoading, triangleCount, vertexCount, engineModel, setupOpen, onSetupClose }: ViewportOverlayProps): React.JSX.Element {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);
  const unwrap = useStore(generateStore, (state) => state.unwrap);
  const buildingGeneratedSet = useStore(generateStore, (state) => (state.status === 'running' && state.step === 'validate' ? state.fraction : null));
  const busy = describeViewportBusy(modelLoading, unwrap, host.entering ? 0 : buildingGeneratedSet);
  return (
    <>
      <ViewportCorner
        viewport={viewport}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
        settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change} />}
        gridShown={settings.grid}
        onGridShownChange={(grid) => change({ grid })}
      >
        <ViewportStats triangleCount={triangleCount} vertexCount={vertexCount} />
      </ViewportCorner>
      {host.open !== null && layerViews !== null && host.bakeSizePx !== null && (
        <ProjectionModeView
          session={host.open.session}
          viewport={viewport}
          layers={layerViews.layers}
          bakeSizePx={host.bakeSizePx}
          onEdited={host.noteEdited}
          onExit={async () => void (await host.leave('exit'))}
          onBake={async (result) => void (await host.leave('bake', result))}
          onError={host.reportModeError}
          inputLocked={inputLocked}
        />
      )}
      <HostMessage failure={host.leaveFailure} onRetry={() => void host.retry()} onDiscard={host.discard} />
      {setupOpen && engineModel !== null && <SetupOverlayHost viewport={viewport} engineModel={engineModel} onClose={onSetupClose} />}
      {busy !== null && <LoadingOverlay {...busy} />}
    </>
  );
}

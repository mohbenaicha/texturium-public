import { useState } from 'react';
import { useStore } from 'zustand';
import { AtlasPreview, generateStore } from '../generation';
import { ProjectionModeView } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import { ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import type { SetLayerViews } from './host/describeSetLayers';
import { HostMessage } from './host/HostMessage';
import type { ProjectionHost } from './host/useProjectionHost';
import { useViewportSettings } from './useViewportSettings';

interface ViewportOverlayProps {
  viewport: Viewport;
  store: ProjectStore;
  host: ProjectionHost;
  layerViews: SetLayerViews | null; // the open set's layers; null while no set is open
  inputLocked: boolean; // the project list is opening
}

// What is drawn over the viewport: the corner with the gear popover, the atlas preview of a running Generate, the projection tools of the open set and the leave-failure message.
export function ViewportOverlay({ viewport, store, host, layerViews, inputLocked }: ViewportOverlayProps): React.JSX.Element {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);
  const atlasPreview = useStore(generateStore, (state) => state.atlasPreview);
  return (
    <>
      <ViewportCorner viewport={viewport} settingsOpen={settingsOpen} onSettingsOpenChange={setSettingsOpen} settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change} />} />
      <AtlasPreview atlas={atlasPreview} />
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
    </>
  );
}

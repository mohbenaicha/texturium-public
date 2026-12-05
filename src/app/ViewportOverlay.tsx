import { useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import type { LoadedModel, SetImages } from '../projection/engine';
import { ProjectionModeView } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import { meshEditStore } from '../meshEdit/meshEditStore';
import { MeshEditView } from '../meshEdit/ui/MeshEditView';
import { Icon, IconButton, LoadingOverlay } from '../ui-kit';
import { ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { describeViewportBusy } from './describeViewportBusy';
import type { MaskAlbedoOutcome } from './generate/loadMaskAlbedo';
import { SetupOverlayHost } from './generate/SetupOverlayHost';
import type { SetLayerViews } from './host/describeSetLayers';
import { HostMessage } from './host/HostMessage';
import type { ProjectionHost } from './host/useProjectionHost';
import { SaveEditsMessage } from './meshEdit/SaveEditsMessage';
import { ProjectMasksControl } from './masks/ProjectMasksControl';
import { NormalToolbar } from './normal/NormalToolbar';
import type { NormalReauthorView } from './normal/useNormalReauthor';
import type { MasksUi } from './masks/useMasksController';
import type { MeshEditMode } from './meshEdit/useMeshEditMode';
import { useViewportSettings } from '../shell';
import { ViewportStats } from './ViewportStats';
import { waitForPaint } from './waitForPaint';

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
  loadMaskAlbedo: () => Promise<MaskAlbedoOutcome>; // the albedo picture the setup snapshots of Metal-Roughness are drawn from (mask-generation R23)
  meshEdit: MeshEditMode; // the mesh edit mode (spec mesh/edit)
  masks: MasksUi; // the project's material masks (mask-mode R17)
  hasMasksRecord: boolean; // the project has a masks record, so the Material Masks button is shown
  canWrite: boolean; // false while another tab holds the project: the masks can be seen, not changed
  confirmBake?: () => Promise<boolean>; // asked before a mask set's Bake replaces edited masks (mask-mode R13)
  prepareBake?: () => Promise<{ images?: SetImages } | null>; // upscales the images before the bake when asked to (upscale R5)
  normal: Pick<NormalReauthorView, 'panelOpen' | 'state' | 'message' | 'session' | 'sharpenable'>; // the normal map tools (normal-reauthor R3)
}

// What is drawn over the viewport: the corner with the gear popover and the model's counts, the projection tools of the open set, the leave-failure message and, while something is loading (the model, UVs or a projection set being built), the loading overlay.
export function ViewportOverlay({ viewport, store, host, layerViews, inputLocked, modelLoading, triangleCount, vertexCount, engineModel, setupOpen, onSetupClose, loadMaskAlbedo, meshEdit, masks, hasMasksRecord, canWrite, confirmBake, prepareBake, normal }: ViewportOverlayProps): React.JSX.Element {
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
        moreButtons={
          <>
            <IconButton
              testId="viewport-edit-mesh"
              tutorial="viewport-edit-mesh"
              label="Edit mesh"
              icon={<Icon name="edit-mesh" />}
              pressed={meshEdit.running !== null}
              disabled={meshEdit.running === null && meshEdit.entryBlock !== null}
              {...(meshEdit.entryBlock === null ? {} : { disabledReason: meshEdit.entryBlock })}
              onClick={meshEdit.enter}
            />
            <ProjectMasksControl masks={masks} hasRecord={hasMasksRecord} setOpen={host.open !== null} canWrite={canWrite} />
          </>
        }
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
          hiddenTexelsFor={host.hiddenTexelsFor}
          onBake={async (result, hiddenTexels) => void (await host.leave('bake', result, hiddenTexels))}
          onError={host.reportModeError}
          {...(confirmBake === undefined ? {} : { confirmBake })}
          {...(prepareBake === undefined ? {} : { prepareBake })}
          waitForPaint={waitForPaint}
          inputLocked={inputLocked}
        />
      )}
      {normal.panelOpen && <NormalToolbar state={normal.state} message={normal.message} session={normal.session} sharpenable={normal.sharpenable} />}
      {meshEdit.running !== null && (
        <MeshEditView
          edit={meshEdit.running}
          store={meshEditStore}
          canRestore={meshEdit.canRestore}
          working={meshEdit.working}
          onApply={meshEdit.apply}
          onCancel={meshEdit.close}
          onRestore={meshEdit.restore}
          leavePrompt={meshEdit.leavePrompt}
          onLeaveChoice={meshEdit.answerLeave}
        />
      )}
      <HostMessage failure={host.leaveFailure} onRetry={() => void host.retry()} onDiscard={host.discard} />
      <SaveEditsMessage failure={meshEdit.saveFailure} onAnswer={meshEdit.answerSave} />
      {setupOpen && engineModel !== null && <SetupOverlayHost viewport={viewport} engineModel={engineModel} onClose={onSetupClose} loadAlbedo={loadMaskAlbedo} />}
      {busy !== null && <LoadingOverlay {...busy} />}
    </>
  );
}

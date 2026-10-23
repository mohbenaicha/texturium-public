import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { AtlasPreview, GeneratePanel, generateStore } from '../generation';
import { checkUvOverlap, loadModel } from '../projection/engine';
import { ProjectionModeView, ProjectionsTab } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import { QuotaWarning } from '../projects/ui/QuotaWarning';
import { ViewportCanvas, ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { AppShell } from './AppShell';
import { describeSetLayers } from './host/describeSetLayers';
import { HostMessage } from './host/HostMessage';
import { SavedSetsList } from './host/SavedSetsList';
import { useEngineModel } from './host/useEngineModel';
import { useGenerateWiring } from './host/useGenerateWiring';
import { useProjectionHost } from './host/useProjectionHost';
import { LeftPanel } from './LeftPanel';
import { rememberOpenProject } from './openProjectMemory';
import { RightPanel } from './RightPanel';
import { ReadOnlyBanner } from './ReadOnlyBanner';
import { StatusBar } from './StatusBar';
import { TexturesTab } from './textures/TexturesTab';
import { TopBar } from './TopBar';
import { saveThumbnailFlow } from './saveThumbnailFlow';
import { useLeaveProject } from './useLeaveProject';
import { useProjectExport } from './useProjectExport';
import { useProjectLock } from './useProjectLock';
import { useProjectModel } from './useProjectModel';
import { useShellPanels } from './useShellPanels';
import { useStorageWarning } from './useStorageWarning';
import { useUvLayout } from './uv/useUvLayout';
import { UvTab } from './uv/UvTab';
import { useViewportSettings } from './useViewportSettings';
import './ProjectView.css';

// An open project: the shell around the viewport, with the project's stored model shown in it.
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const shell = useShellPanels();
  const { leftTab, setLeftTab, shadingMode, closeTexture } = shell;
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);
  const { project, error, textures, reload: reloadModel } = useProjectModel(store, projectId, viewport);
  const uvLayout = useUvLayout({ active: leftTab === 'uv', store, project: error === null ? project : null, loadModel, checkUvOverlap });

  useEffect(() => {
    void rememberOpenProject(store, projectId);
  }, [store, projectId]);

  useEffect(() => closeTexture, [projectId, closeTexture]);

  useEffect(() => {
    viewport?.setShadingMode(shadingMode);
  }, [viewport, shadingMode]);

  const lock = useProjectLock(projectId);
  const canWrite = lock === 'held'; // another tab holding the project makes this one read-only
  const modelShown = project !== null && error === null;
  const storage = useStorageWarning(store);
  const { check: checkStorage } = storage;
  const engine = useEngineModel({ store, project: modelShown ? project : null, loadModel });
  const atlasPreview = useStore(generateStore, (state) => state.atlasPreview);
  const taskRunning = useStore(generateStore, (state) => state.status === 'running' || state.unwrap.status === 'running');
  const host = useProjectionHost({ store, projectId, viewport, engineModel: engine.model, canWrite, taskRunning, reportFull: storage.reportFull, reloadModel });
  const generate = useGenerateWiring({ store, projectId, viewport, engineModel: engine.model, project: modelShown ? project : null, host, canWrite, reloadModel, reportFull: storage.reportFull });
  useEffect(() => {
    if (host.open !== null) setLeftTab('projections');
  }, [host.open, setLeftTab]);
  useEffect(() => {
    if (viewport === null || !modelShown || !canWrite) return;
    let live = true; // a capture that finishes after the view closed or lost its lock must not write over another tab's thumbnail
    void saveThumbnailFlow(projectId, { viewport, store, shouldSave: () => live }).then(async () => {
      if (live) await checkStorage();
    });
    return () => {
      live = false;
    };
  }, [viewport, modelShown, canWrite, projectId, store, checkStorage]);
  const projectExport = useProjectExport(store, project === null ? null : { id: projectId, name: project.name });
  const leave = useLeaveProject({ store, projectId, viewport, canSaveThumbnail: modelShown && canWrite, isSetOpen: host.open !== null, leaveSet: () => host.leave('exit') });

  const taskBlock = taskRunning ? 'Wait for the current task to finish.' : null; // leaving would cancel the run; an unwrap replaces the model mid-export
  const exportBlock = host.open !== null ? 'Exit projection mode to export.' : taskBlock;

  const layerViews = host.open === null ? null : describeSetLayers(host.open.set);
  const projectionsTab =
    host.open === null || layerViews === null ? (
      <SavedSetsList rows={host.rows} disabledReason={host.disabledReason} enterError={host.enterError?.message ?? null} onEnter={(setId) => void host.enter(setId)} />
    ) : (
      <ProjectionsTab session={host.open.session} layers={layerViews.layers} auxCount={layerViews.auxCount} />
    );

  return (
    <AppShell
      topBar={
        <TopBar
          shadingMode={shadingMode}
          onShadingModeChange={shell.setShadingMode}
          onResetView={() => viewport?.resetView()}
          onOpenProject={() => void leave.showProjectList()}
          onOpenSettings={() => void leave.showSettings()}
          settingsDisabledReason={taskBlock}
          onExportProject={() => void projectExport.start()}
          exporting={projectExport.exporting}
          exportDisabledReason={exportBlock}
        />
      }
      left={<LeftPanel tab={leftTab} onTabChange={setLeftTab} content={{ textures: <TexturesTab key={projectId} textures={textures} openIndex={shell.textureOverlay} onOpen={shell.openTexture} onClose={closeTexture} />, uv: <UvTab key={projectId} state={uvLayout} zoom={shell.uvZoom} onZoomChange={shell.setUvZoom} overlay={shell.uvOverlay} onOverlayChange={shell.setUvOverlay} coverageAvailable={false} />, projections: projectionsTab }} />}
      viewport={
        <ViewportCanvas
          onReady={setViewport}
          overlay={(ready) => (
            <>
              <ViewportCorner
                viewport={ready}
                settingsOpen={settingsOpen}
                onSettingsOpenChange={setSettingsOpen}
                settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change} />}
              />
              <AtlasPreview atlas={atlasPreview} />
              {host.open !== null && layerViews !== null && host.bakeSizePx !== null && (
                <ProjectionModeView
                  session={host.open.session}
                  viewport={ready}
                  layers={layerViews.layers}
                  bakeSizePx={host.bakeSizePx}
                  onEdited={host.noteEdited}
                  onExit={async () => void (await host.leave('exit'))}
                  onBake={async (result) => void (await host.leave('bake', result))}
                  onError={host.reportModeError}
                  inputLocked={leave.leavingForList}
                />
              )}
              <HostMessage failure={host.leaveFailure} onRetry={() => void host.retry()} onDiscard={host.discard} />
            </>
          )}
        />
      }
      right={
        <RightPanel>
          {lock === 'read-only' && <ReadOnlyBanner />}
          {generate.ready && <GeneratePanel {...generate.panel} debugDisabled />}
          {storage.warn && project !== null && (
            <QuotaWarning estimate={storage.estimate} full={storage.full} onExport={() => void projectExport.start()} exporting={projectExport.exporting} error={projectExport.error} exportDisabledReason={exportBlock} />
          )}
          {!(storage.warn && project !== null) && projectExport.error !== null && <p role="alert">{projectExport.error}</p>}
          {generate.settingsFailure !== null && <p role="alert">{generate.settingsFailure}</p>}
          {error !== null && <p role="alert">{error}</p>}
          {host.modeError !== null && <p role="alert">{host.modeError}</p>}
        </RightPanel>
      }
      status={<StatusBar triangleCount={project?.mesh.triangleCount ?? null} vertexCount={project?.mesh.vertexCount ?? null} uvStatus={project?.mesh.uvSource ?? 'none'} debugLabel={null} />}
    />
  );
}

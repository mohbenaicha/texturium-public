import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { AtlasPreview, GeneratePanel, generateStore } from '../generation';
import { checkUvOverlap, loadModel } from '../projection/engine';
import { ProjectionModeView, ProjectionsTab } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import { QuotaWarning } from '../projects/ui/QuotaWarning';
import { ViewportCanvas, ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { AppShell } from './AppShell';
import { useAppBackends } from './backends/AppBackendsProvider';
import { describeSetLayers } from './host/describeSetLayers';
import { HostMessage } from './host/HostMessage';
import { SavedSetsList } from './host/SavedSetsList';
import { useEngineModel } from './host/useEngineModel';
import { useGenerateHost } from './host/useGenerateHost';
import { useGeneratePanelFeed } from './host/useGeneratePanelFeed';
import { useSavedEnhancer } from './host/useSavedEnhancer';
import { useGenerateSettingsSync } from './host/useGenerateSettingsSync';
import { useProjectionHost } from './host/useProjectionHost';
import { LeftPanel } from './LeftPanel';
import { openProjectList } from './openProjectList';
import { openSettings } from './openSettings';
import { forgetOpenProject, rememberOpenProject } from './openProjectMemory';
import { RightPanel } from './RightPanel';
import { ReadOnlyBanner } from './ReadOnlyBanner';
import { listHash, settingsHash } from './router';
import { useShellStore } from './shellStore';
import { StatusBar } from './StatusBar';
import { TexturesTab } from './textures/TexturesTab';
import { TopBar } from './TopBar';
import { saveThumbnailFlow } from './saveThumbnailFlow';
import { useProjectExport } from './useProjectExport';
import { useProjectLock } from './useProjectLock';
import { useProjectModel } from './useProjectModel';
import { useStorageWarning } from './useStorageWarning';
import { useUvLayout } from './uv/useUvLayout';
import { UvTab } from './uv/UvTab';
import { useViewportSettings } from './useViewportSettings';
import './ProjectView.css';

// An open project: the shell around the viewport, with the project's stored model shown in it.
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const leftTab = useShellStore((state) => state.leftTab);
  const setLeftTab = useShellStore((state) => state.setLeftTab);
  const shadingMode = useShellStore((state) => state.shadingMode);
  const setShadingMode = useShellStore((state) => state.setShadingMode);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);
  const { project, error, textures, reload: reloadModel } = useProjectModel(store, projectId, viewport);
  const textureOverlay = useShellStore((state) => state.textureOverlay);
  const openTexture = useShellStore((state) => state.openTexture);
  const closeTexture = useShellStore((state) => state.closeTexture);
  const uvZoom = useShellStore((state) => state.uvZoom);
  const setUvZoom = useShellStore((state) => state.setUvZoom);
  const uvOverlay = useShellStore((state) => state.uvOverlay);
  const setUvOverlay = useShellStore((state) => state.setUvOverlay);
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
  const backends = useAppBackends();
  const feed = useGeneratePanelFeed({ keys: backends.keys, keysLoaded: backends.keysLoaded, panel: generateStore, maxTextureSize: viewport?.renderer.capabilities.maxTextureSize ?? null, discover: backends.discoverModels });
  const savedEnhancer = useSavedEnhancer(store, generateStore, feed.ready);
  const settingsSync = useGenerateSettingsSync({ store, projectId, panel: generateStore, ready: feed.ready, canWrite, onFull: storage.reportFull });
  const generateHost = useGenerateHost({ store, projectId, panel: generateStore, backends, viewport, engineModel: engine.model, project: modelShown ? project : null, host, canWrite, reloadModel });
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

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [leavingForList, setLeavingForList] = useState(false); // the open set is being saved: the mode takes no edits meanwhile
  const showProjectList = async (): Promise<void> => {
    setLeavingForList(true);
    try {
      await runOpenProjectList();
    } finally {
      if (mounted.current) setLeavingForList(false);
    }
  };
  const runOpenProjectList = (): Promise<void> =>
    openProjectList({
      isSetOpen: host.open !== null,
      leaveSet: () => host.leave('exit'),
      close: {
        saveThumbnail: async () => {
          if (viewport !== null && modelShown && canWrite) await saveThumbnailFlow(projectId, { viewport, store });
        },
        forgetOpenProject: () => forgetOpenProject(store),
        showList: () => {
          window.location.hash = listHash();
        },
        isStillOpen: () => mounted.current,
      },
    });

  const showSettings = async (): Promise<void> => {
    setLeavingForList(true);
    try {
      await openSettings({
        isSetOpen: host.open !== null,
        leaveSet: () => host.leave('exit'),
        isStillOpen: () => mounted.current,
        show: () => {
          window.location.hash = settingsHash('api-keys');
        },
      });
    } finally {
      if (mounted.current) setLeavingForList(false);
    }
  };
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
          onShadingModeChange={setShadingMode}
          onResetView={() => viewport?.resetView()}
          onOpenProject={() => void showProjectList()}
          onOpenSettings={() => void showSettings()}
          settingsDisabledReason={taskBlock}
          onExportProject={() => void projectExport.start()}
          exporting={projectExport.exporting}
          exportDisabledReason={exportBlock}
        />
      }
      left={<LeftPanel tab={leftTab} onTabChange={setLeftTab} content={{ textures: <TexturesTab key={projectId} textures={textures} openIndex={textureOverlay} onOpen={openTexture} onClose={closeTexture} />, uv: <UvTab key={projectId} state={uvLayout} zoom={uvZoom} onZoomChange={setUvZoom} overlay={uvOverlay} onOverlayChange={setUvOverlay} coverageAvailable={false} />, projections: projectionsTab }} />}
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
                  inputLocked={leavingForList}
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
          {settingsSync.seeded && savedEnhancer.applied && <GeneratePanel {...generateHost} debugDisabled />}
          {storage.warn && project !== null && (
            <QuotaWarning estimate={storage.estimate} full={storage.full} onExport={() => void projectExport.start()} exporting={projectExport.exporting} error={projectExport.error} exportDisabledReason={exportBlock} />
          )}
          {!(storage.warn && project !== null) && projectExport.error !== null && <p role="alert">{projectExport.error}</p>}
          {settingsSync.failure !== null && <p role="alert">{settingsSync.failure}</p>}
          {error !== null && <p role="alert">{error}</p>}
          {host.modeError !== null && <p role="alert">{host.modeError}</p>}
        </RightPanel>
      }
      status={<StatusBar triangleCount={project?.mesh.triangleCount ?? null} vertexCount={project?.mesh.vertexCount ?? null} uvStatus={project?.mesh.uvSource ?? 'none'} debugLabel={null} />}
    />
  );
}

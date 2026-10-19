import { useEffect, useRef, useState } from 'react';
import { checkUvOverlap, loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { QuotaWarning } from '../projects/ui/QuotaWarning';
import { ViewportCanvas, ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { AppShell } from './AppShell';
import { closeProject } from './closeProject';
import { LeftPanel } from './LeftPanel';
import { forgetOpenProject, rememberOpenProject } from './openProjectMemory';
import { RightPanel } from './RightPanel';
import { ReadOnlyBanner } from './ReadOnlyBanner';
import { listHash } from './router';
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

const EMPTY_TAB = <p className="project-view__empty">Nothing to show yet.</p>;

// An open project: the shell around the viewport, with the project's stored model shown in it.
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const leftTab = useShellStore((state) => state.leftTab);
  const setLeftTab = useShellStore((state) => state.setLeftTab);
  const shadingMode = useShellStore((state) => state.shadingMode);
  const setShadingMode = useShellStore((state) => state.setShadingMode);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);
  const { project, error, textures } = useProjectModel(store, projectId, viewport);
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

  const openProjectList = (): Promise<void> =>
    closeProject({
      saveThumbnail: async () => {
        if (viewport !== null && modelShown && canWrite) await saveThumbnailFlow(projectId, { viewport, store });
      },
      forgetOpenProject: () => forgetOpenProject(store),
      showList: () => {
        window.location.hash = listHash();
      },
      isStillOpen: () => mounted.current,
    });

  return (
    <AppShell
      topBar={<TopBar shadingMode={shadingMode} onShadingModeChange={setShadingMode} onResetView={() => viewport?.resetView()} onOpenProject={() => void openProjectList()} />}
      left={<LeftPanel tab={leftTab} onTabChange={setLeftTab} content={{ textures: <TexturesTab key={projectId} textures={textures} openIndex={textureOverlay} onOpen={openTexture} onClose={closeTexture} />, uv: <UvTab key={projectId} state={uvLayout} zoom={uvZoom} onZoomChange={setUvZoom} overlay={uvOverlay} onOverlayChange={setUvOverlay} coverageAvailable={false} />, projections: EMPTY_TAB }} />}
      viewport={
        <ViewportCanvas
          onReady={setViewport}
          overlay={(ready) => (
            <ViewportCorner
              viewport={ready}
              settingsOpen={settingsOpen}
              onSettingsOpenChange={setSettingsOpen}
              settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change} />}
            />
          )}
        />
      }
      right={
        <RightPanel>
          {lock === 'read-only' && <ReadOnlyBanner />}
          {storage.warn && project !== null && <QuotaWarning estimate={storage.estimate} full={storage.full} onExport={() => void projectExport.start()} exporting={projectExport.exporting} error={projectExport.error} />}
          {error !== null && <p role="alert">{error}</p>}
        </RightPanel>
      }
      status={<StatusBar triangleCount={project?.mesh.triangleCount ?? null} vertexCount={project?.mesh.vertexCount ?? null} uvStatus={project?.mesh.uvSource ?? 'none'} debugLabel={null} />}
    />
  );
}

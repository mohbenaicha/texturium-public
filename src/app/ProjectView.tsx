import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { ViewportCanvas, type Viewport } from '../viewport';
import { AppShell } from './AppShell';
import { describeSetLayers } from './host/describeSetLayers';
import { useEngineModel } from './host/useEngineModel';
import { useGenerateWiring } from './host/useGenerateWiring';
import { useProjectionHost } from './host/useProjectionHost';
import { rememberOpenProject } from './openProjectMemory';
import { ProjectLeftPanel } from './ProjectLeftPanel';
import { ProjectRightPanel } from './ProjectRightPanel';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';
import { useLeaveProject } from './useLeaveProject';
import { useProjectExport } from './useProjectExport';
import { useProjectLock } from './useProjectLock';
import { useProjectModel } from './useProjectModel';
import { useProjectThumbnail } from './useProjectThumbnail';
import { useShellPanels } from './useShellPanels';
import { useStorageWarning } from './useStorageWarning';
import { ViewportOverlay } from './ViewportOverlay';
import './ProjectView.css';

// An open project: the shell around the viewport, with the project's stored model shown in it.
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const shell = useShellPanels();
  const { setLeftTab, shadingMode, closeTexture } = shell;
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const { project, error, textures, reload: reloadModel } = useProjectModel(store, projectId, viewport);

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
  const shownProject = modelShown ? project : null;
  const storage = useStorageWarning(store);
  const engine = useEngineModel({ store, project: shownProject, loadModel });
  const taskRunning = useStore(generateStore, (state) => state.status === 'running' || state.unwrap.status === 'running');
  const host = useProjectionHost({ store, projectId, viewport, engineModel: engine.model, canWrite, taskRunning, reportFull: storage.reportFull, reloadModel });
  const generate = useGenerateWiring({ store, projectId, viewport, engineModel: engine.model, project: shownProject, host, canWrite, reloadModel, reportFull: storage.reportFull });
  useEffect(() => {
    if (host.open !== null) setLeftTab('projections');
  }, [host.open, setLeftTab]);
  useProjectThumbnail({ store, projectId, viewport, enabled: modelShown && canWrite, onSaved: storage.check });
  const projectExport = useProjectExport(store, project === null ? null : { id: projectId, name: project.name });
  const leave = useLeaveProject({ store, projectId, viewport, canSaveThumbnail: modelShown && canWrite, isSetOpen: host.open !== null, leaveSet: () => host.leave('exit') });

  const taskBlock = taskRunning ? 'Wait for the current task to finish.' : null; // leaving would cancel the run; an unwrap replaces the model mid-export
  const exportBlock = host.open !== null ? 'Exit projection mode to export.' : taskBlock;
  const layerViews = host.open === null ? null : describeSetLayers(host.open.set);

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
      left={<ProjectLeftPanel store={store} projectId={projectId} shell={shell} textures={textures} uvProject={shownProject} host={host} layerViews={layerViews} />}
      viewport={<ViewportCanvas onReady={setViewport} overlay={(ready) => <ViewportOverlay viewport={ready} store={store} host={host} layerViews={layerViews} inputLocked={leave.leavingForList} />} />}
      right={<ProjectRightPanel readOnly={lock === 'read-only'} generate={generate} storage={storage} hasProject={project !== null} projectExport={projectExport} exportDisabledReason={exportBlock} modelError={error} modeError={host.modeError} />}
      status={<StatusBar triangleCount={project?.mesh.triangleCount ?? null} vertexCount={project?.mesh.vertexCount ?? null} uvStatus={project?.mesh.uvSource ?? 'none'} debugLabel={null} />}
    />
  );
}

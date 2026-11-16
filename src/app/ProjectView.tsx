import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import { meshEditSaveStore } from '../meshEdit/apply/saveState';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { AppShell, rememberOpenProject, useRouteGuard, usePanelWidths, useProjectLock, useStorageWarning } from '../shell';
import { ViewportCanvas, type Viewport } from '../viewport';
import { shortcutSetFor } from './shortcutSetFor';
import { describeSetLayers } from './host/describeSetLayers';
import { useEngineModel } from './host/useEngineModel';
import { createLayerPictureDeps, useLayerPictures } from './host/useLayerPictures';
import { useGenerateWiring } from './host/useGenerateWiring';
import { useMeshEditMode } from './meshEdit/useMeshEditMode';
import { useProjectionHost } from './host/useProjectionHost';
import { ProjectLeftPanel } from './ProjectLeftPanel';
import { ProjectRightPanel } from './ProjectRightPanel';
import { ProjectTopBar } from './ProjectTopBar';
import { useLeaveProject } from './useLeaveProject';
import { useProjectExport } from './useProjectExport';
import { useModelDownload } from './useModelDownload';
import { useProjectModel } from './useProjectModel';
import { useProjectThumbnail } from './useProjectThumbnail';
import { useShellPanels } from './useShellPanels';
import { useAppliedPictures } from './textures/useAppliedPictures';
import { useOrphanSetFileSweep } from './generate/useOrphanSetFileSweep';
import { useOrphanPictureSweep } from './textures/useOrphanPictureSweep';
import { ViewportOverlay } from './ViewportOverlay';
import './ProjectView.css';

// An open project: the shell around the viewport, with the project's stored model shown in it.
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const shell = useShellPanels();
  const panels = usePanelWidths(store);
  const { setLeftTab, shadingMode } = shell;
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const { project, loading, error, textures, materials, modelKey, reload: reloadModel, refreshProject, adoptProject } = useProjectModel(store, projectId, viewport);

  useEffect(() => {
    void rememberOpenProject(store, projectId);
  }, [store, projectId]);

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
  const host = useProjectionHost({ store, projectId, viewport, engineModel: engine.model, canWrite, taskRunning, reportFull: storage.reportFull, materials, onPicturesChanged: () => void refreshProject() });
  const { unreadable } = useAppliedPictures({ store, projectId, project: shownProject, materials, modelKey, viewport });
  const storingEdits = useStore(meshEditSaveStore, (state) => state.phase !== 'idle'); // mesh edit R33: the applied edits are being stored, or storing failed
  const setOrTaskBlock = host.open !== null || host.busy || taskRunning || storingEdits ? 'Wait for the current task to finish.' : null; // textures R16, R18
  const pictureLockReason = !canWrite ? 'This project is open in another tab.' : setOrTaskBlock;
  const modelDownload = useModelDownload({ store, project: shownProject, materials, blockReason: setOrTaskBlock }); // reads and writes nothing in the project, so read-only does not stop it
  useOrphanPictureSweep({ store, projectId, enabled: modelShown && canWrite });
  useOrphanSetFileSweep({ store, projectId, enabled: modelShown && canWrite });
  const generate = useGenerateWiring({ store, projectId, viewport, engineModel: engine.model, project: shownProject, host, canWrite, reloadModel, reportFull: storage.reportFull });
  useEffect(() => {
    if (host.open !== null) setLeftTab('projections');
  }, [host.open, setLeftTab]);
  useProjectThumbnail({ store, projectId, viewport, enabled: modelShown && canWrite, onSaved: storage.check });
  const projectExport = useProjectExport(store, project === null ? null : { id: projectId, name: project.name });
  const leave = useLeaveProject({ store, projectId, viewport, canSaveThumbnail: modelShown && canWrite, isSetOpen: host.open !== null, leaveSet: () => host.leave('exit') });

  const [setupOpen, setSetupOpen] = useState(false); // the custom generation setup overlay (custom R2)
  const closeSetup = useCallback(() => setSetupOpen(false), []);
  const meshEdit = useMeshEditMode({ store, projectId, viewport, project: shownProject, modelLoading: loading, canWrite, busy: setOrTaskBlock !== null || setupOpen, reloadModel, adoptProject });
  const hasHiddenParts = !loading && (viewport?.modelAsset()?.meshes.some((mesh) => mesh.hidden !== undefined) ?? false);

  const taskBlock = taskRunning ? 'Wait for the current task to finish.' : null; // leaving would cancel the run; an unwrap replaces the model mid-export
  useRouteGuard(async () => {
    // Back, Forward or a typed address (projects R15): the same leave as the buttons, and a running task refuses the move
    if (taskBlock !== null) {
      generateStore.getState().setNotice(taskBlock);
      return false;
    }
    if (!(await meshEdit.requestLeave())) return false; // mesh edit R4: unapplied edits ask Apply, Discard or Stay
    return host.open === null || (await host.leave('exit'));
  });
  const exportBlock = host.open !== null ? 'Exit projection mode to export.' : taskBlock;
  const layerPictureDeps = useMemo(() => createLayerPictureDeps(store), [store]);
  const layerPictures = useLayerPictures(projectId, host.open?.set ?? null, layerPictureDeps);
  const layerViews = host.open === null ? null : describeSetLayers(host.open.set, layerPictures);
  const engineModelReady = engine.model !== null;
  useEffect(() => {
    if (taskRunning || host.open !== null || !engineModelReady) {
      // a run, a set opening or a lost model takes the viewport; the overlay does not return with the model, and the panel does not stay in Custom without it (custom R30)
      if (setupOpen) generateStore.getState().setMode('standard');
      closeSetup();
    }
  }, [taskRunning, host.open, engineModelReady, setupOpen, closeSetup]);
  useEffect(() => closeSetup(), [projectId, closeSetup]); // the edits belong to the project they were made in

  return (
    <AppShell
      panels={panels}
      locked={setupOpen || meshEdit.running !== null || storingEdits}
      rightLocked={meshEdit.running !== null || storingEdits}
      topBar={
        <ProjectTopBar
          projectName={project?.name ?? null}
          onOpenProjects={() => void leave.showProjectList()}
          onOpenSettings={() => void leave.showSettings()}
          settingsDisabledReason={taskBlock}
          onExportProject={() => void projectExport.start()}
          exporting={projectExport.exporting}
          exportDisabledReason={exportBlock}
          onDownloadModel={() => void modelDownload.start()}
          downloadingModel={modelDownload.downloading}
          downloadModelDisabledReason={modelDownload.disabledReason}
        />
      }
      left={<ProjectLeftPanel store={store} projectId={projectId} shell={shell} projectName={project?.name ?? ''} pictureProject={shownProject} textures={textures} materials={materials} unreadable={unreadable} pictureLockReason={pictureLockReason} refreshPictures={refreshProject} uvProject={shownProject} host={host} layerViews={layerViews} />}
      viewport={
        <ViewportCanvas
          shortcuts={shortcutSetFor({ meshEditRunning: meshEdit.running !== null, projectionOpen: host.open !== null })}
          onReady={setViewport}
          overlay={(ready) => (
            <ViewportOverlay
              viewport={ready}
              store={store}
              host={host}
              layerViews={layerViews}
              inputLocked={leave.leavingForList}
              modelLoading={loading}
              triangleCount={project?.mesh.triangleCount ?? null}
              vertexCount={project?.mesh.vertexCount ?? null}
              engineModel={engine.model}
              setupOpen={setupOpen}
              onSetupClose={closeSetup}
              meshEdit={meshEdit}
            />
          )}
        />
      }
      right={<ProjectRightPanel projectId={projectId} readOnly={lock === 'read-only'} generate={generate} {...(hasHiddenParts ? { uvNotice: 'Hidden parts will be shown.' } : {})} setupLocked={setupOpen} {...(engine.model === null || !canWrite ? {} : { onSetUpCustom: () => setSetupOpen(true) })} storage={storage} hasProject={project !== null} projectExport={projectExport} exportDisabledReason={exportBlock} modelError={error} modeError={host.modeError} downloadError={modelDownload.message} />}
    />
  );
}

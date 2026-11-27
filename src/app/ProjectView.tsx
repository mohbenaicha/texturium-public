import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import { meshEditSaveStore } from '../meshEdit/apply/saveState';
import { useMasksPackagePrompt } from '../materialMasks/ui';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { AppShell, rememberOpenProject, useRouteGuard, usePanelWidths, useProjectLock, useStorageWarning } from '../shell';
import { ViewportCanvas, type Viewport } from '../viewport';
import { shortcutSetFor } from './shortcutSetFor';
import { describeSetLayers } from './host/describeSetLayers';
import { setKindStepsOf } from './host/setKindSteps';
import { useEngineModel } from './host/useEngineModel';
import { createLayerPictureDeps, useLayerPictures } from './host/useLayerPictures';
import { useGenerateWiring } from './host/useGenerateWiring';
import { useMeshEditMode } from './meshEdit/useMeshEditMode';
import { useConfirmMasksReplace } from './masks/useConfirmMasksReplace';
import { useNormalReauthor } from './normal/useNormalReauthor';
import { useMasksController } from './masks/useMasksController';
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
import { ownImagesOf, readModelAlbedoOf } from './textures/modelImageReaders';
import { describeUvNotice } from './describeUvNotice';
import { loadMaskAlbedo, type MaskAlbedoOutcome } from './generate/loadMaskAlbedo';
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
  const masks = useMasksController({ store, projectId, viewport, project: shownProject, materials, engineModel: engine.model });
  const host = useProjectionHost({ store, projectId, viewport, engineModel: engine.model, canWrite, taskRunning, reportFull: storage.reportFull, materials, masks: masks.controller, onPicturesChanged: () => void refreshProject() });
  const confirmReplace = useConfirmMasksReplace({ controller: masks.controller });
  const normal = useNormalReauthor({ store, projectId, viewport, project: shownProject, engineModel: engine.model, canWrite, projectionOpen: host.open !== null, taskRunning: taskRunning || host.busy, onSaved: () => void refreshProject() }); // a set being entered or left is a running task for the rows, as for the sets' own Enter (R2 row 5)
  const flushMasks = useCallback(async (): Promise<void> => {
    // mask-mode R14, normal-reauthor R13: the masks and the open normal map are saved before the project closes, is exported or downloaded as a model
    await Promise.all([masks.controller.flush(), normal.session.flush()]);
  }, [masks.controller, normal.session]);
  const afterFlush = (action: () => void | Promise<void>) => (): void => void flushMasks().then(action);
  const { unreadable } = useAppliedPictures({ store, projectId, project: shownProject, materials, modelKey, viewport });
  const storingEdits = useStore(meshEditSaveStore, (state) => state.phase !== 'idle'); // mesh edit R33: the applied edits are being stored, or storing failed
  const setOrTaskBlock = host.open !== null || host.busy || taskRunning || storingEdits ? 'Wait for the current task to finish.' : null; // textures R16, R18
  const pictureLockReason = !canWrite ? 'This project is open in another tab.' : setOrTaskBlock;
  const modelDownload = useModelDownload({ store, project: shownProject, materials, blockReason: setOrTaskBlock }); // reads and writes nothing in the project, so read-only does not stop it
  useOrphanPictureSweep({ store, projectId, enabled: modelShown && canWrite });
  useOrphanSetFileSweep({ store, projectId, enabled: modelShown && canWrite });
  const masksPackage = useMasksPackagePrompt(); // mask-generation R5: asked before the first paid call of a mask run; its dialog is drawn with the viewport
  const generate = useGenerateWiring({ store, projectId, viewport, engineModel: engine.model, project: shownProject, materials, textures, onPicturesChanged: () => void refreshProject(), host, canWrite, reloadModel, reportFull: storage.reportFull, ensureMasksPackage: masksPackage.ensure, normalPanelOpen: normal.panelOpen });
  useEffect(() => {
    if (host.open !== null) setLeftTab('projections');
  }, [host.open, setLeftTab]);
  useProjectThumbnail({ store, projectId, viewport, enabled: modelShown && canWrite, onSaved: storage.check });
  const projectExport = useProjectExport(store, project === null ? null : { id: projectId, name: project.name });
  const leave = useLeaveProject({ store, projectId, viewport, canSaveThumbnail: modelShown && canWrite, isSetOpen: host.open !== null, leaveSet: async () => {
      const left = await host.leave('exit');
      if (left) await flushMasks();
      return left;
    } });
  const showProjectList = afterFlush(() => leave.showProjectList());
  const showSettings = afterFlush(() => leave.showSettings());

  const [setupOpen, setSetupOpen] = useState(false); // the custom generation setup overlay (custom R2)
  const closeSetup = useCallback(() => setSetupOpen(false), []);
  const readMaskAlbedo = useCallback(async (): Promise<MaskAlbedoOutcome> => { // mask-generation R23: the setup snapshots of Metal-Roughness come from the albedo
    if (materials == null) return { ok: false, error: { category: 'engine', retryable: false, message: 'The model is not ready yet.' } };
    return loadMaskAlbedo({ projectId, materials: ownImagesOf(textures ?? [], materials) }, { store, decodeImage: (blob) => createImageBitmap(blob), readModelAlbedo: readModelAlbedoOf(textures ?? []) });
  }, [store, projectId, materials, textures]);
  const meshEdit = useMeshEditMode({ store, projectId, viewport, project: shownProject, modelLoading: loading, canWrite, busy: setOrTaskBlock !== null || setupOpen, reloadModel, adoptProject });
  const hasHiddenParts = !loading && (viewport?.modelAsset()?.meshes.some((mesh) => mesh.hidden !== undefined) ?? false);
  const uvNotice = describeUvNotice({ hasHiddenParts, hasMasksRecord: project?.masks !== undefined || masks.state !== null, hasNormalRecipes: (project?.normalRecipes?.length ?? 0) > 0, hasHeightRecipes: project?.normalRecipes?.some((recipe) => recipe.baseKind === 'height') ?? false });

  const taskBlock = taskRunning ? 'Wait for the current task to finish.' : null; // leaving would cancel the run; an unwrap replaces the model mid-export
  useRouteGuard(async () => {
    // Back, Forward or a typed address (projects R15): the same leave as the buttons, and a running task refuses the move
    if (taskBlock !== null) {
      generateStore.getState().setNotice(taskBlock);
      return false;
    }
    if (!(await meshEdit.requestLeave())) return false; // mesh edit R4: unapplied edits ask Apply, Discard or Stay
    const left = host.open === null || (await host.leave('exit'));
    if (left) await flushMasks();
    return left;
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
          onOpenProjects={showProjectList}
          onOpenSettings={showSettings}
          settingsDisabledReason={taskBlock}
          onExportProject={afterFlush(() => projectExport.start())}
          exporting={projectExport.exporting}
          exportDisabledReason={exportBlock}
          onDownloadModel={afterFlush(() => modelDownload.start())}
          downloadingModel={modelDownload.downloading}
          downloadModelDisabledReason={modelDownload.disabledReason}
        />
      }
      left={<ProjectLeftPanel store={store} projectId={projectId} shell={shell} projectName={project?.name ?? ''} pictureProject={shownProject} textures={textures} materials={materials} unreadable={unreadable} pictureLockReason={pictureLockReason} refreshPictures={refreshProject} uvProject={shownProject} host={host} layerViews={layerViews} normal={normal} />}
      viewport={
        <>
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
              loadMaskAlbedo={readMaskAlbedo}
              meshEdit={meshEdit}
              masks={masks}
              hasMasksRecord={project?.masks !== undefined || masks.state !== null}
              canWrite={canWrite}
              normal={normal}
              {...(host.open !== null && setKindStepsOf(host.open.set).confirmsReplace(host.open.set) ? { confirmBake: confirmReplace.confirm } : {})}
            />
          )}
        />
        {masksPackage.dialog}
        {confirmReplace.dialog}
        </>
      }
      right={<ProjectRightPanel projectId={projectId} readOnly={lock === 'read-only'} generate={generate} {...(uvNotice === null ? {} : { uvNotice })} setupLocked={setupOpen} {...(engine.model === null || !canWrite ? {} : { onSetUpCustom: () => setSetupOpen(true) })} storage={storage} hasProject={project !== null} projectExport={projectExport} exportDisabledReason={exportBlock} modelError={error} modeError={host.modeError} downloadError={modelDownload.message} />}
    />
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { generateStore } from '../generation';
import { meshEditSaveStore } from '../meshEdit/apply/saveState';
import { useMasksPackagePrompt } from '../materialMasks/ui';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { readTextureSizeOf } from '../textureSize/textureSize';
import { AppShell, rememberOpenProject, usePanelWidths, useProjectLock, useStorageWarning } from '../shell';
import { ViewportCanvas, type Viewport } from '../viewport';
import { shortcutSetFor } from './shortcutSetFor';
import { describeSetLayers } from './host/describeSetLayers';
import { setKindStepsOf } from './host/setKindSteps';
import { useEngineModel } from './host/useEngineModel';
import { createLayerPictureDeps, useLayerPictures } from './host/useLayerPictures';
import { useBakeUpscale } from './host/useBakeUpscale';
import { useGenerateWiring } from './host/useGenerateWiring';
import { useMeshEditMode } from './meshEdit/useMeshEditMode';
import { useConfirmMasksReplace } from './masks/useConfirmMasksReplace';
import { useNormalReauthor } from './normal/useNormalReauthor';
import { useMasksController } from './masks/useMasksController';
import { useProjectionHost } from './host/useProjectionHost';
import { ProjectLeftPanel } from './ProjectLeftPanel';
import { ProjectRightPanel } from './ProjectRightPanel';
import { ProjectTopBar } from './ProjectTopBar';
import { computeBlockReasons, computeShellLocks } from './projectView/computeProjectLocks';
import { useCustomSetup, useCustomSetupCloseRules } from './projectView/useCustomSetup';
import { useProjectLeaving } from './projectView/useProjectLeaving';
import { useProjectExport } from './useProjectExport';
import { useModelDownload } from './useModelDownload';
import { useProjectModel } from './useProjectModel';
import { useProjectThumbnail } from './useProjectThumbnail';
import { useShellPanels } from './useShellPanels';
import { useAppliedPictures } from './textures/useAppliedPictures';
import { useOrphanSetFileSweep } from './generate/useOrphanSetFileSweep';
import { useOrphanPictureSweep } from './textures/useOrphanPictureSweep';
import { describeUvNotice } from './describeUvNotice';
import { ViewportOverlay } from './ViewportOverlay';
import { ProjectReveals } from './tutorial/ProjectReveals';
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
  const host = useProjectionHost({ store, projectId, viewport, engineModel: engine.model, canWrite, taskRunning, reportFull: storage.reportFull, materials, masks: masks.controller, onPicturesChanged: () => void refreshProject(), textureSizePx: readTextureSizeOf(project) });
  const confirmReplace = useConfirmMasksReplace({ controller: masks.controller });
  const normal = useNormalReauthor({ store, projectId, viewport, project: shownProject, engineModel: engine.model, canWrite, projectionOpen: host.open !== null, taskRunning: taskRunning || host.busy, onSaved: () => void refreshProject() }); // a set being entered or left is a running task for the rows, as for the sets' own Enter (R2 row 5)
  const flushMasks = useCallback(async (): Promise<void> => {
    // mask-mode R14, normal-reauthor R13: the masks and the open normal map are saved before the project closes, is exported or downloaded as a model
    await Promise.all([masks.controller.flush(), normal.session.flush()]);
  }, [masks.controller, normal.session]);
  const afterFlush = (action: () => void | Promise<void>) => (): void => void flushMasks().then(action);
  const { unreadable } = useAppliedPictures({ store, projectId, project: shownProject, materials, modelKey, viewport });
  const storingEdits = useStore(meshEditSaveStore, (state) => state.phase !== 'idle'); // mesh edit R33: the applied edits are being stored, or storing failed
  const { taskBlock, setOrTaskBlock, pictureLockReason, exportBlock } = computeBlockReasons({ canWrite, taskRunning, setOpen: host.open !== null, setBusy: host.busy, storingEdits });
  const modelDownload = useModelDownload({ store, project: shownProject, materials, blockReason: setOrTaskBlock }); // reads and writes nothing in the project, so read-only does not stop it
  useOrphanPictureSweep({ store, projectId, enabled: modelShown && canWrite });
  useOrphanSetFileSweep({ store, projectId, enabled: modelShown && canWrite });
  const masksPackage = useMasksPackagePrompt(); // mask-generation R5: asked before the first paid call of a mask run; its dialog is drawn with the viewport
  const generate = useGenerateWiring({ store, projectId, viewport, engineModel: engine.model, project: shownProject, materials, textures, onPicturesChanged: () => void refreshProject(), host, canWrite, reloadModel, reportFull: storage.reportFull, ensureMasksPackage: masksPackage.ensure, normalPanelOpen: normal.panelOpen });
  const bakeUpscale = useBakeUpscale({ store, projectId, open: host.open }); // upscale R4, R5: its dialog is drawn with the viewport
  useEffect(() => {
    if (host.open !== null) setLeftTab('projections');
  }, [host.open, setLeftTab]);
  useProjectThumbnail({ store, projectId, viewport, enabled: modelShown && canWrite, onSaved: storage.check });
  const projectExport = useProjectExport(store, project === null ? null : { id: projectId, name: project.name });

  const customSetup = useCustomSetup({ store, projectId, materials, textures });
  const meshEdit = useMeshEditMode({ store, projectId, viewport, project: shownProject, modelLoading: loading, canWrite, busy: setOrTaskBlock !== null || customSetup.open, reloadModel, adoptProject });
  const hasHiddenParts = !loading && (viewport?.modelAsset()?.meshes.some((mesh) => mesh.hidden !== undefined) ?? false);
  const uvNotice = describeUvNotice({ hasHiddenParts, hasMasksRecord: project?.masks !== undefined || masks.state !== null, hasNormalRecipes: (project?.normalRecipes?.length ?? 0) > 0, hasHeightRecipes: project?.normalRecipes?.some((recipe) => recipe.baseKind === 'height') ?? false });

  const leaving = useProjectLeaving({ store, projectId, viewport, canSaveThumbnail: modelShown && canWrite, host, taskBlock, requestEditorLeave: meshEdit.requestLeave, flushPendingSaves: flushMasks });
  const layerPictureDeps = useMemo(() => createLayerPictureDeps(store), [store]);
  const layerPictures = useLayerPictures(projectId, host.open?.set ?? null, layerPictureDeps);
  const layerViews = host.open === null ? null : describeSetLayers(host.open.set, layerPictures);
  useCustomSetupCloseRules({ setup: customSetup, projectId, taskRunning, openSet: host.open, engineModelReady: engine.model !== null });
  const shellLocks = computeShellLocks({ setupOpen: customSetup.open, meshEditRunning: meshEdit.running !== null, storingEdits });

  return (
    <AppShell
      panels={panels}
      {...shellLocks}
      topBar={
        <ProjectTopBar
          projectName={project?.name ?? null}
          onOpenProjects={leaving.showProjectList}
          onOpenSettings={leaving.showSettings}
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
              inputLocked={leaving.leavingForList}
              modelLoading={loading}
              triangleCount={project?.mesh.triangleCount ?? null}
              vertexCount={project?.mesh.vertexCount ?? null}
              engineModel={engine.model}
              setupOpen={customSetup.open}
              onSetupClose={customSetup.close}
              loadMaskAlbedo={customSetup.loadMaskAlbedo}
              meshEdit={meshEdit}
              masks={masks}
              hasMasksRecord={project?.masks !== undefined || masks.state !== null}
              canWrite={canWrite}
              normal={normal}
              prepareBake={bakeUpscale.prepareBake}
              {...(host.open !== null && setKindStepsOf(host.open.set).confirmsReplace(host.open.set) ? { confirmBake: confirmReplace.confirm } : {})}
            />
          )}
        />
        {masksPackage.dialog}
        {confirmReplace.dialog}
        {bakeUpscale.dialog}
        <ProjectReveals shell={shell} host={host} setup={engine.model === null || !canWrite ? null : customSetup} normal={normal} />
        </>
      }
      right={<ProjectRightPanel onUpscaleChange={bakeUpscale.chooseUpscale} projectId={projectId}readOnly={lock === 'read-only'} generate={generate} {...(uvNotice === null ? {} : { uvNotice })} setupLocked={customSetup.open} {...(engine.model === null || !canWrite ? {} : { onSetUpCustom: customSetup.show })} storage={storage} textureSizePx={readTextureSizeOf(project)} hasProject={project !== null} projectExport={projectExport} exportDisabledReason={exportBlock} modelError={error} modeError={host.modeError} downloadError={modelDownload.message} />}
    />
  );
}

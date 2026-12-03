import { useCallback, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { CHANNEL_PROFILES, generateStore, SetupOverlay, type CustomPlanRecord, type SheetPreview, type UserCameraRecord } from '../../generation';
import { captureSheet, captureSnapshots, chooseCameras, DEFAULT_SELECTION_OPTIONS, fitAuxGrid, fitSheet, measureTrimRects, type LoadedModel } from '../../projection/engine';
import type { Viewport } from '../../viewport';
import { CameraPlacement, type CameraPlacementProps } from '../customCameras/CameraPlacement';
import { waitForPaint as waitForNextPaint } from '../waitForPaint';
import { createSheetModels } from './buildCustomGenerateInputs';
import type { MaskAlbedoOutcome } from './loadMaskAlbedo';
import { previewAuxSheet } from './previewAuxSheet';
import { captureSetupPreview, describeSheetPreviews } from './setupPreview';
import { useSetupPictures, type TakePictures } from './useSetupPictures';

interface SetupOverlayHostProps {
  viewport: Pick<Viewport, 'renderer' | 'snapshotLook' | 'cameraRig' | 'setProjection' | 'handle'>;
  engineModel: LoadedModel;
  onClose: () => void;
  capture?: typeof captureSetupPreview;
  describePreviews?: typeof describeSheetPreviews;
  waitForPaint?: () => Promise<void>;
  loadAlbedo?: () => Promise<MaskAlbedoOutcome>; // mask-generation R23: Metal-Roughness draws the snapshots from the albedo; the host closes the bitmap
  previewAux?: typeof previewAuxSheet; // custom R51: the aux card's Preview atlas
  chooseViews?: typeof chooseCameras; // custom-cameras R25: asks whether a placed camera sees anything
}

const today = (): string => new Date().toISOString().slice(0, 10);
const ABORTED = { ok: false as const, message: '' }; // never read: an aborted take is dropped

/**
 * Custom R2, R3, R7: the setup overlay over the viewport, fed from the Generate panel's state. It takes the pictures of the visible tab's cameras and again when
 * the atlas render or the tile border changes, and it alone mounts camera placement (custom-cameras R17). The gear has already turned Custom on; Confirm stores the plan and keeps it,
 * Cancel (or Escape, or failed snapshots of the core cameras) drops the edits and switches back to Standard.
 */
export function SetupOverlayHost({ viewport, engineModel, onClose, capture = captureSetupPreview, describePreviews = describeSheetPreviews, waitForPaint = waitForNextPaint, loadAlbedo, previewAux = previewAuxSheet, chooseViews = chooseCameras }: SetupOverlayHostProps): React.JSX.Element {
  const { customPlan, customSetups, catalog, hasKey, maxTextureSize, atlasRender, tileBorder, channel } = useStore(generateStore);
  const auxiliary = CHANNEL_PROFILES[channel].hasAuxiliarySheet; // mask-generation R17, R20: a mask run has no auxiliary sheet
  const [shown, setShown] = useState<UserCameraRecord[] | null>(() => customPlan?.userCameras ?? null);
  const [withAux, setWithAux] = useState(() => auxiliary && customPlan !== null && customPlan.aux !== null); // custom-cameras R27: as the overlay first reports it, so the pictures are taken once
  const showPlan = useCallback((cameras: UserCameraRecord[] | null, wanted: boolean): void => {
    setShown(cameras);
    setWithAux(wanted);
  }, []);
  const [placed, setPlaced] = useState<{ room: number; done: CameraPlacementProps['onDone']; drawing: AbortController } | null>(null); // given while cameras are being placed
  const latest = useRef({ viewport, onClose, capture, waitForPaint, loadAlbedo });
  latest.current = { viewport, onClose, capture, waitForPaint, loadAlbedo };
  const closeToStandard = (): void => { // the gear switched Custom on; leaving without Confirm switches back (R1)
    generateStore.getState().setMode('standard');
    latest.current.onClose();
  };

  const take: TakePictures = async (cameras, signal, wantsAux) => {
    const { viewport: seen, capture: render, waitForPaint: paint } = latest.current;
    await paint(); // "Taking snapshots" is on screen before the engine's blocking work
    if (signal.aborted) return ABORTED;
    const engine = { chooseCameras, measureTrimRects, captureSnapshots };
    let albedo: ImageBitmap | undefined;
    if (channel === 'metal-rough' && latest.current.loadAlbedo !== undefined) { // mask-generation R23
      const loaded = await latest.current.loadAlbedo();
      if (signal.aborted) {
        if (loaded.ok) loaded.value.close();
        return ABORTED;
      }
      if (!loaded.ok) return { ok: false, message: loaded.error.message };
      albedo = loaded.value;
    }
    try {
      const request = { atlasRender, tileBorder, ...(albedo === undefined ? {} : { albedo }), ...(cameras === null ? {} : { coreViews: cameras }), ...(wantsAux ? { withAux: true } : {}) }; // custom-cameras R20, R27
      const result = await render({ renderer: seen.renderer, model: engineModel, engine, snapshotLook: seen.snapshotLook }, request, { signal, onProgress: () => undefined });
      return result.ok ? result : { ok: false, message: result.error.message };
    } catch (problem) {
      return { ok: false, message: `The snapshots could not be taken: ${problem instanceof Error ? problem.message : String(problem)}` }; // e.g. a lost GPU context
    } finally {
      albedo?.close();
    }
  };
  const { simple, customOf } = useSetupPictures({
    shown,
    withAux,
    inputs: [engineModel, atlasRender, tileBorder, channel],
    take,
    onSimpleFailure: (message) => {
      generateStore.getState().setNotice(message);
      closeToStandard();
    },
    onAuxFailure: (message) => generateStore.getState().setNotice(message), // custom-cameras R27
  });

  const previewsOf = useCallback(
    (plan: CustomPlanRecord): (SheetPreview | null)[] => {
      const preview = plan.userCameras === undefined ? simple : customOf(plan.userCameras).preview;
      return preview === null ? [] : describePreviews(plan, preview.measured, { engine: { fitSheet, fitAuxGrid }, listCanvases: createSheetModels(catalog, maxTextureSize).listCanvases, maxRenderPx: maxTextureSize });
    },
    [simple, customOf, describePreviews, catalog, maxTextureSize],
  );

  // Custom R51: the aux card's Preview atlas. The paint wait puts the busy state on screen before the engine's blocking work.
  const previewAuxOf = useCallback(
    async (plan: CustomPlanRecord) => {
      await waitForPaint();
      const deps = { renderer: viewport.renderer, model: engineModel, engine: { chooseCameras, measureTrimRects, fitSheet, fitAuxGrid, captureSheet }, listCanvases: createSheetModels(catalog, maxTextureSize).listCanvases, maxRenderPx: maxTextureSize, snapshotLook: viewport.snapshotLook };
      return previewAux({ plan, atlasRender, tileBorder }, deps, { signal: new AbortController().signal, onProgress: () => undefined });
    },
    [previewAux, waitForPaint, viewport, engineModel, catalog, maxTextureSize, atlasRender, tileBorder],
  );

  // custom-cameras R28: the picture of one taken camera, drawn as the strip's pictures are; none when placement has ended or the take fails.
  const pictureOf = async (camera: UserCameraRecord, signal: AbortSignal): ReturnType<NonNullable<CameraPlacementProps['picture']>> => {
    const result = await take([camera], signal, false);
    const blob = result.ok ? result.value.snapshots[0] : undefined;
    const trim = result.ok ? result.value.measured.trims[0] : undefined;
    return signal.aborted || blob === undefined || trim === undefined ? null : { blob, trim };
  };

  // custom-cameras R25: the engine's own selection of this one view says whether it sees anything.
  const refuseCamera = (camera: UserCameraRecord): string | null => {
    try {
      const result = chooseViews(viewport.renderer, engineModel, { ...DEFAULT_SELECTION_OPTIONS, coreViews: [camera], stopRule: 'count', count: 0, maxAux: 0, extraCandidates: false });
      if (result.ok) return null;
      return result.error.code === 'view-empty' ? 'The square shows no part of the model.' : result.error.message;
    } catch (problem) {
      return `The camera could not be checked: ${problem instanceof Error ? problem.message : String(problem)}`;
    }
  };

  const finishPlacing = (cameras: UserCameraRecord[]): void => {
    if (placed === null) return;
    placed.drawing.abort();
    setPlaced(null);
    placed.done(cameras);
  };

  return (
    <>
      <SetupOverlay
        activePlan={customPlan}
        snapshots={simple?.snapshots ?? null}
        trims={simple?.measured.trims ?? null}
        previewsOf={previewsOf}
        userViews={{
          picturesOf: (cameras) => {
            const { preview, problem } = customOf(cameras);
            return { snapshots: preview?.snapshots ?? null, trims: preview?.measured.trims ?? null, problem };
          },
          onShow: showPlan,
          onPlace: (room) => new Promise((resolve) => setPlaced({ room, done: resolve, drawing: new AbortController() })),
          onCancelPlace: () => finishPlacing([]),
        }}
        catalog={catalog}
        hasKey={hasKey}
        maxTextureSize={maxTextureSize}
        today={today()}
        savedSetups={customSetups}
        auxiliary={auxiliary}
        onPreviewAux={previewAuxOf}
        atlasRender={atlasRender}
        onAtlasRenderChange={generateStore.getState().setAtlasRender}
        onConfirm={(plan) => {
          generateStore.getState().confirmCustomPlan(plan);
          onClose();
        }}
        onCancel={closeToStandard}
        onSaveSetup={generateStore.getState().saveCustomSetup}
        onDeleteSetup={generateStore.getState().deleteCustomSetup}
      />
      {placed !== null && (
        <CameraPlacement
          viewport={viewport}
          bounds={engineModel.bounds}
          refuse={refuseCamera}
          room={placed.room}
          picture={(camera) => pictureOf(camera, placed.drawing.signal)}
          onDone={finishPlacing}
        />
      )}
    </>
  );
}

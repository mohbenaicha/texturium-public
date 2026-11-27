import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { CHANNEL_PROFILES, generateStore, SetupOverlay, type CustomPlanRecord, type SheetPreview } from '../../generation';
import { captureSheet, captureSnapshots, chooseCameras, fitAuxGrid, fitSheet, measureTrimRects, type LoadedModel } from '../../projection/engine';
import type { Viewport } from '../../viewport';
import { waitForPaint as waitForNextPaint } from '../waitForPaint';
import { createSheetModels } from './buildCustomGenerateInputs';
import type { MaskAlbedoOutcome } from './loadMaskAlbedo';
import { previewAuxSheet } from './previewAuxSheet';
import { captureSetupPreview, describeSheetPreviews, type SetupPreview } from './setupPreview';

interface SetupOverlayHostProps {
  viewport: Pick<Viewport, 'renderer' | 'snapshotLook'>;
  engineModel: LoadedModel;
  onClose: () => void;
  capture?: typeof captureSetupPreview;
  describePreviews?: typeof describeSheetPreviews;
  waitForPaint?: () => Promise<void>;
  loadAlbedo?: () => Promise<MaskAlbedoOutcome>; // mask-generation R23: Metal-Roughness draws the snapshots from the albedo; the host closes the bitmap
  previewAux?: typeof previewAuxSheet; // custom R51: the aux card's Preview atlas
}

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Custom R2, R3, R7: the setup overlay over the viewport, fed from the Generate panel's state. It takes the snapshots when it opens and again when
 * the atlas render or the tile border changes. The gear has already turned Custom on; Confirm stores the plan and keeps it, Cancel (or Escape, or failed
 * snapshots) drops the edits and switches back to Standard.
 */
export function SetupOverlayHost({ viewport, engineModel, onClose, capture = captureSetupPreview, describePreviews = describeSheetPreviews, waitForPaint = waitForNextPaint, loadAlbedo, previewAux = previewAuxSheet }: SetupOverlayHostProps): React.JSX.Element {
  const { customPlan, customSetups, catalog, hasKey, maxTextureSize, atlasRender, tileBorder, channel } = useStore(generateStore);
  const [preview, setPreview] = useState<SetupPreview | null>(null);
  const latest = useRef({ viewport, onClose, capture, waitForPaint, loadAlbedo });
  latest.current = { viewport, onClose, capture, waitForPaint, loadAlbedo };
  const closeToStandard = (): void => { // the gear switched Custom on; leaving without Confirm switches back (R1)
    generateStore.getState().setMode('standard');
    latest.current.onClose();
  };

  useEffect(() => {
    setPreview(null);
    const controller = new AbortController();
    void (async () => {
      const { viewport: shown, capture: take, waitForPaint: paint } = latest.current;
      await paint(); // "Taking snapshots" is on screen before the engine's blocking work
      if (controller.signal.aborted) return;
      const engine = { chooseCameras, measureTrimRects, captureSnapshots };
      let albedo: ImageBitmap | undefined;
      if (channel === 'metal-rough' && latest.current.loadAlbedo !== undefined) { // mask-generation R23
        const loaded = await latest.current.loadAlbedo();
        if (controller.signal.aborted) {
          if (loaded.ok) loaded.value.close();
          return;
        }
        if (!loaded.ok) {
          generateStore.getState().setNotice(loaded.error.message);
          closeToStandard();
          return;
        }
        albedo = loaded.value;
      }
      let result: Awaited<ReturnType<typeof captureSetupPreview>>;
      try {
        result = await take({ renderer: shown.renderer, model: engineModel, engine, snapshotLook: shown.snapshotLook }, { atlasRender, tileBorder, ...(albedo === undefined ? {} : { albedo }) }, { signal: controller.signal, onProgress: () => undefined });
      } catch (problem) {
        if (controller.signal.aborted) return;
        generateStore.getState().setNotice(`The snapshots could not be taken: ${problem instanceof Error ? problem.message : String(problem)}`); // e.g. a lost GPU context
        closeToStandard();
        return;
      } finally {
        albedo?.close();
      }
      if (controller.signal.aborted) return;
      if (!result.ok) {
        generateStore.getState().setNotice(result.error.message);
        closeToStandard();
        return;
      }
      setPreview(result.value);
    })();
    return () => controller.abort();
  }, [engineModel, atlasRender, tileBorder, channel]);

  const previewsOf = useCallback(
    (plan: CustomPlanRecord): (SheetPreview | null)[] => (preview === null ? [] : describePreviews(plan, preview.measured, { engine: { fitSheet, fitAuxGrid }, listCanvases: createSheetModels(catalog, maxTextureSize).listCanvases, maxRenderPx: maxTextureSize })),
    [preview, describePreviews, catalog, maxTextureSize],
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

  return (
    <SetupOverlay
      activePlan={customPlan}
      snapshots={preview?.snapshots ?? null}
      trims={preview?.measured.trims ?? null}
      previewsOf={previewsOf}
      catalog={catalog}
      hasKey={hasKey}
      maxTextureSize={maxTextureSize}
      today={today()}
      savedSetups={customSetups}
      auxiliary={CHANNEL_PROFILES[channel].hasAuxiliarySheet} // mask-generation R17, R20: a mask run has no auxiliary sheet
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
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { generateStore, SetupOverlay, type CustomPlanRecord, type SheetPreview } from '../../generation';
import { captureSnapshots, chooseCameras, fitAuxGrid, fitSheet, measureTrimRects, type LoadedModel } from '../../projection/engine';
import type { Viewport } from '../../viewport';
import { waitForPaint as waitForNextPaint } from '../waitForPaint';
import { createSheetModels } from './buildCustomGenerateInputs';
import { captureSetupPreview, describeSheetPreviews, type SetupPreview } from './setupPreview';

interface SetupOverlayHostProps {
  viewport: Pick<Viewport, 'renderer' | 'snapshotLook'>;
  engineModel: LoadedModel;
  onClose: () => void;
  capture?: typeof captureSetupPreview;
  describePreviews?: typeof describeSheetPreviews;
  waitForPaint?: () => Promise<void>;
}

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Custom R2, R3, R7: the setup overlay over the viewport, fed from the Generate panel's state. It takes the snapshots when it opens and again when
 * the atlas render or the tile border changes. The gear has already turned Custom on; Confirm stores the plan and keeps it, Cancel (or Escape, or failed
 * snapshots) drops the edits and switches back to Standard.
 */
export function SetupOverlayHost({ viewport, engineModel, onClose, capture = captureSetupPreview, describePreviews = describeSheetPreviews, waitForPaint = waitForNextPaint }: SetupOverlayHostProps): React.JSX.Element {
  const { customPlan, customSetups, catalog, hasKey, maxTextureSize, atlasRender, tileBorder } = useStore(generateStore);
  const [preview, setPreview] = useState<SetupPreview | null>(null);
  const latest = useRef({ viewport, onClose, capture, waitForPaint });
  latest.current = { viewport, onClose, capture, waitForPaint };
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
      let result: Awaited<ReturnType<typeof captureSetupPreview>>;
      try {
        result = await take({ renderer: shown.renderer, model: engineModel, engine, snapshotLook: shown.snapshotLook }, { atlasRender, tileBorder }, { signal: controller.signal, onProgress: () => undefined });
      } catch (problem) {
        if (controller.signal.aborted) return;
        generateStore.getState().setNotice(`The snapshots could not be taken: ${problem instanceof Error ? problem.message : String(problem)}`); // e.g. a lost GPU context
        closeToStandard();
        return;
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
  }, [engineModel, atlasRender, tileBorder]);

  const previewsOf = useCallback(
    (plan: CustomPlanRecord): (SheetPreview | null)[] => (preview === null ? [] : describePreviews(plan, preview.measured, { engine: { fitSheet, fitAuxGrid }, listCanvases: createSheetModels(catalog, maxTextureSize).listCanvases, maxRenderPx: maxTextureSize })),
    [preview, describePreviews, catalog, maxTextureSize],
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

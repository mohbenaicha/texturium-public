import { useEffect, useRef, useState } from 'react';
import type { BaseMaterialTable } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { MasksPanel, type PanelRevealHandlers, type RowLabels } from '../../materialMasks/ui';
import { useRevealOnTour } from '../../tutorial';
import { REVEAL_MASK_SELECT } from '../tutorial/revealIds';
import { MaskDisplayControl, SET_OPEN_REASON } from './MaskDisplayControl';
import type { MasksUi } from './useMasksController';

interface ProjectMasksControlProps {
  masks: MasksUi;
  hasRecord: boolean; // the project has a masks record (R17)
  setOpen: boolean; // a projection set is open: the button is off (R17)
  canWrite: boolean;
}

const NO_SOURCE_ALBEDO = 'The source albedo is no longer available.';
const asList = (labels: RowLabels): readonly number[] => (typeof labels === 'number' ? [labels] : labels);

/** Mask-mode R17-R19: the Material Masks button of the viewport corner and, in its popover, the mask core's panel wired to the project's masks controller. */
export function ProjectMasksControl({ masks, hasRecord, setOpen, canWrite }: ProjectMasksControlProps): React.JSX.Element | null {
  const { controller, state } = masks;
  const [table, setTable] = useState<BaseMaterialTable | null>(null);
  const [tableProblem, setTableProblem] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadBaseMaterials().then(
      (loaded) => !cancelled && setTable(loaded),
      () => !cancelled && setTableProblem('The materials could not be loaded.'),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  const panelReveal = useRef<PanelRevealHandlers | null>(null);
  useRevealOnTour(REVEAL_MASK_SELECT, { open: () => panelReveal.current?.open(), close: () => panelReveal.current?.close() }); // the first swatch, for its properties block
  if (!hasRecord && state === null) return null;
  const message = state?.message ?? controller.message();
  return (
    <MaskDisplayControl
      hasLabels={state !== null}
      overlay={masks.overlayOn}
      onOverlayChange={masks.setOverlayOn}
      opacity={masks.opacity}
      onOpacityChange={masks.setOpacity}
      lockedReason={setOpen ? SET_OPEN_REASON : null}
      controls={
        <MasksPanel
          revealRef={panelReveal}
          record={state?.record.core ?? null}
          table={table}
          tableProblem={tableProblem}
          stale={state?.stale ?? false}
          canWrite={canWrite}
          onRowMaterial={(labels, material) => controller.editRows(asList(labels), { material })}
          onRowRough={(labels, rough) => controller.editRows(asList(labels), { rough })}
          onRowMetal={(labels, metal) => controller.editRows(asList(labels), { metal })}
          onRowMix={(labels, mix) => controller.editRows(asList(labels), { mix })}
          hasAlbedo={state?.albedoAvailable ?? false}
          onResetAll={controller.resetAll}
          onFeather={controller.setFeather}
          onHighlight={masks.setHighlight}
          notice={() => (
            <>
              {state !== null && !state.albedoAvailable ? <p className="masks-panel__notice" role="status">{NO_SOURCE_ALBEDO}</p> : null}
              {message === null ? null : <p className="masks-panel__notice" role="alert">{message}</p>}
            </>
          )}
        />
      }
    />
  );
}

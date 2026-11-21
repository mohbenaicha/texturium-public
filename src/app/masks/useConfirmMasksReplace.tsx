import { useCallback, useState } from 'react';
import { DEFAULT_FEATHER, isRowAtDefaults, type BaseMaterialTable } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { ConfirmDialog } from '../../ui-kit';
import type { MasksController } from './MasksController';

interface MasksReplacePrompt {
  /** Resolves true to go on with the bake: at once when the current masks are untouched or absent, else after the user's answer. */
  confirm(): Promise<boolean>;
  dialog: React.JSX.Element;
}

interface Options {
  controller: Pick<MasksController, 'state'>;
  loadTable?: () => Promise<BaseMaterialTable>;
}

/**
 * Mask-mode R13: a Bake masks that would replace masks the user has edited (a row off its defaults, or the feather changed) first asks "Replace the current material masks?".
 * Cancel comes first and stops the bake; masks that are still as made are replaced without asking.
 */
export function useConfirmMasksReplace({ controller, loadTable = loadBaseMaterials }: Options): MasksReplacePrompt {
  const [answer, setAnswer] = useState<((replace: boolean) => void) | null>(null);
  const confirm = useCallback(async (): Promise<boolean> => {
    const current = controller.state();
    if (current === null) return true;
    const table = await loadTable().catch(() => null);
    const core = current.record.core;
    const edited = core.feather !== DEFAULT_FEATHER || table === null || core.rows.some((row) => !isRowAtDefaults(row, table)); // masks that cannot be compared count as edited
    if (!edited) return true;
    return new Promise<boolean>((resolve) => setAnswer(() => resolve));
  }, [controller, loadTable]);
  const settle = (replace: boolean): void => {
    answer?.(replace);
    setAnswer(null);
  };
  const dialog = (
    <ConfirmDialog open={answer !== null} title="Replace the current material masks?" confirmLabel="Replace" busy={false} onConfirm={() => settle(true)} onCancel={() => settle(false)}>
      <p>Your changes to the current masks are lost when this bake replaces them.</p>
    </ConfirmDialog>
  );
  return { confirm, dialog };
}

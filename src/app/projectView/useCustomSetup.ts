import { useCallback, useEffect, useState } from 'react';
import { generateStore } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectionHost } from '../host/useProjectionHost';
import { loadMaskAlbedo, type MaskAlbedoOutcome } from '../generate/loadMaskAlbedo';
import { ownImagesOf, readModelAlbedoOf } from '../textures/modelImageReaders';
import type { useProjectModel } from '../useProjectModel';

type ShownModel = ReturnType<typeof useProjectModel>;

interface CustomSetupOptions {
  store: ProjectStore;
  projectId: string;
  materials: ShownModel['materials'];
  textures: ShownModel['textures'];
}

interface CustomSetup {
  open: boolean; // the custom generation setup overlay (custom R2)
  show(): void;
  close(): void;
  loadMaskAlbedo(): Promise<MaskAlbedoOutcome>;
}

/** Whether the custom setup overlay is up, and the albedo its snapshots are drawn from. Its close rules are useCustomSetupCloseRules. */
export function useCustomSetup({ store, projectId, materials, textures }: CustomSetupOptions): CustomSetup {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const readMaskAlbedo = useCallback(async (): Promise<MaskAlbedoOutcome> => { // mask-generation R23: the setup snapshots of Metal-Roughness come from the albedo
    if (materials == null) return { ok: false, error: { category: 'engine', retryable: false, message: 'The model is not ready yet.' } };
    return loadMaskAlbedo({ projectId, materials: ownImagesOf(textures ?? [], materials) }, { store, decodeImage: (blob) => createImageBitmap(blob), readModelAlbedo: readModelAlbedoOf(textures ?? []) });
  }, [store, projectId, materials, textures]);
  return { open, show: () => setOpen(true), close, loadMaskAlbedo: readMaskAlbedo };
}

interface CloseRuleOptions {
  setup: Pick<CustomSetup, 'open' | 'close'>;
  projectId: string;
  taskRunning: boolean;
  openSet: ProjectionHost['open'];
  engineModelReady: boolean;
}

/** custom R1, R30: when the app itself closes the overlay. Apart from useCustomSetup so the effects run after the other hooks of the view. */
export function useCustomSetupCloseRules({ setup: { open, close }, projectId, taskRunning, openSet, engineModelReady }: CloseRuleOptions): void {
  useEffect(() => {
    if (taskRunning || openSet !== null || !engineModelReady) {
      // a run, a set opening or a lost model takes the viewport; the overlay does not return with the model, and the panel does not stay in Custom without it (custom R30)
      if (open) generateStore.getState().setMode('standard');
      close();
    }
  }, [taskRunning, openSet, engineModelReady, open, close]);
  useEffect(() => close(), [projectId, close]); // the edits belong to the project they were made in
}

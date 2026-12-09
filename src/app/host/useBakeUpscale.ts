import { useCallback } from 'react';
import type { StoreApi } from 'zustand';
import { generateStore, type UpscaleChoice } from '../../generation';
import type { GenerateState } from '../../generation/generateStore';
import type { SetImages } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import { useUpscalePrompt } from '../../upscale/ui/useUpscalePrompt';
import { stockSetImages } from './enterSetFlow';
import type { ProjectionHost } from './useProjectionHost';

interface BakeUpscaleOptions {
  store: Pick<ProjectStore, 'readBlob'>;
  projectId: string;
  open: ProjectionHost['open'];
  panel?: StoreApi<GenerateState>;
  usePrompt?: () => ReturnType<typeof useUpscalePrompt>;
}

interface BakeUpscale {
  prepareBake: () => Promise<{ images?: SetImages } | null>; // null: do not bake (upscale R5, R9)
  chooseUpscale: (choice: UpscaleChoice) => void;
  dialog: React.ReactNode;
}

// Joins the panel's Upscale choice to Bake: the package question when 2x is chosen (R4) and the upscaled images of an albedo set (R5, R12).
export function useBakeUpscale({ store, projectId, open, panel = generateStore, usePrompt = useUpscalePrompt }: BakeUpscaleOptions): BakeUpscale {
  const { ensurePackage, upscale, dialog } = usePrompt();

  const prepareBake = useCallback(async () => {
    if (open === null || panel.getState().upscale !== '2x' || open.session.getSnapshot().kind !== 'albedo') return {};
    return upscale(stockSetImages(projectId, open.set, { store, decodeImage: (blob) => createImageBitmap(blob) }));
  }, [open, panel, projectId, store, upscale]);

  const chooseUpscale = useCallback(
    (choice: UpscaleChoice) => {
      panel.getState().setUpscale(choice);
      if (choice !== '2x') return;
      void ensurePackage().then((ready) => {
        if (!ready) panel.getState().setUpscale('none'); // R4: without the files there is no 2x
      });
    },
    [ensurePackage, panel],
  );

  return { prepareBake, chooseUpscale, dialog };
}

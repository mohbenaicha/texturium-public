import { useEffect, useState } from 'react';
import type { StoreApi } from 'zustand';
import { discoverModels, type GenerateState } from '../../generation';
import { PROVIDERS, type ProviderKeySource } from '../../keys';
import { watchModelCatalog } from '../../shell';

export type PanelFeedVault = Pick<ProviderKeySource, 'isReady' | 'hasKey' | 'resolveKey' | 'on'>;

interface PanelFeedInputs {
  keys: PanelFeedVault;
  keysLoaded: boolean; // the stored vault has been read, so `hasKey` is true to the stored keys
  panel: StoreApi<GenerateState>;
  maxTextureSize: number | null; // the renderer's limit; null until the viewport is ready
  discover?: typeof discoverModels;
}

/**
 * Generate R16, R20: keeps the panel's key flags, model list and device texture limit in step with the vault and the renderer.
 * `ready` is true once the first list has been set, so the project's saved choices (R22) can be applied after it.
 */
export function useGeneratePanelFeed({ keys, keysLoaded, panel, maxTextureSize, discover = discoverModels }: PanelFeedInputs): { ready: boolean } {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (maxTextureSize !== null && maxTextureSize > 0) panel.getState().setMaxTextureSize(maxTextureSize);
  }, [panel, maxTextureSize]);

  useEffect(() => {
    if (!keysLoaded) return;
    const stop = watchModelCatalog({
      keys,
      discover,
      onChange: (keyed, catalog) => {
        for (const provider of PROVIDERS) panel.getState().setHasKey(provider, keyed.includes(provider));
        panel.getState().setCatalog(catalog);
      },
    });
    setReady(true);
    return stop;
  }, [keys, keysLoaded, panel, discover]);

  return { ready };
}

import { useEffect, useState } from 'react';
import type { StoreApi } from 'zustand';
import { discoverModels, type GenerateState, type ProviderModelRecord } from '../../generation';
import { PROVIDERS, type KeyVault, type Provider } from '../../keys';
import { buildModelCatalog } from './buildModelCatalog';

export type PanelFeedVault = Pick<KeyVault, 'status' | 'hasKey' | 'getKey' | 'on'>;

export interface PanelFeedInputs {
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
    const discovered: Partial<Record<Provider, ProviderModelRecord[]>> = {};
    let inFlight: AbortController | null = null;

    const publish = (): Provider[] => {
      const keyed = PROVIDERS.filter((provider) => keys.hasKey(provider));
      for (const provider of PROVIDERS) {
        if (!keyed.includes(provider)) delete discovered[provider];
        panel.getState().setHasKey(provider, keyed.includes(provider));
      }
      panel.getState().setCatalog(buildModelCatalog(keyed, discovered));
      return keyed;
    };

    const discoverAll = (keyed: Provider[]): void => {
      const run = new AbortController();
      inFlight = run;
      for (const provider of keyed) {
        const key = keys.getKey(provider);
        if (key === null) continue;
        void discover(provider, key, run.signal)
          .then((result) => {
            if (run.signal.aborted || !result.ok) return; // a failed request keeps the earlier list; an answer for an older vault state is dropped
            discovered[provider] = result.value;
            publish();
          })
          .catch(() => undefined);
      }
    };

    const sync = (): void => {
      inFlight?.abort();
      inFlight = null;
      const keyed = publish();
      if (keys.status() === 'unlocked') discoverAll(keyed);
    };

    sync();
    setReady(true);
    const stopListening = keys.on('status-changed', sync);
    return () => {
      stopListening();
      inFlight?.abort();
    };
  }, [keys, keysLoaded, panel, discover]);

  return { ready };
}

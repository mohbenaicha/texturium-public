import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { PROVIDERS, type KeyVault, type Provider } from '../../keys';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { AppSettingsRecord, CatalogCacheRecord } from '../../projects/records/appSettingsRecord';
import type { SelectOption } from '../../ui-kit';
import { buildModelCatalog } from '../host/buildModelCatalog';
import { buildEnhancerOptions, parseEnhancerValue } from './buildEnhancerOptions';
import { readCachedModelLists } from './cachedModelLists';

export interface ModelSettingsState {
  loaded: boolean; // the stored vault and the saved settings have both been read
  keyed: Provider[];
  options: SelectOption[];
  value: string;
  saveError: string | null;
  updatedAt: string | null; // when the cached lists were fetched; null while the built-in list is shown
  choose(value: string): Promise<void>;
  adoptCatalog(cache: CatalogCacheRecord): void; // shows a refresh's stored lists
}

type Saved = Pick<AppSettingsRecord, 'enhancer' | 'catalog'>;

/** Settings R5, R6: the enhancer dropdown's options and value from the saved choice, the model lists and the keys now stored. */
export function useModelSettings(store: Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings'>, vault: Pick<KeyVault, 'hasKey' | 'on'>, keysLoaded: boolean): ModelSettingsState {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [, keysChanged] = useReducer((count: number) => count + 1, 0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void store.loadAppSettings().then((settings) => {
      if (mounted.current) setSaved({ enhancer: settings.enhancer, catalog: settings.catalog });
    });
    const stopListening = vault.on('status-changed', keysChanged);
    return () => {
      mounted.current = false;
      stopListening();
    };
  }, [store, vault]);

  const choose = useCallback(
    async (value: string): Promise<void> => {
      if (saved === null) return;
      const previous = saved.enhancer;
      const chosen = parseEnhancerValue(value);
      setSaveError(null);
      setSaved({ ...saved, enhancer: chosen });
      const result = await store.saveAppSettings({ enhancer: chosen });
      if (result.ok || !mounted.current) return;
      setSaved((current) => (current === null ? current : { ...current, enhancer: previous }));
      setSaveError(result.error.message);
    },
    [saved, store],
  );

  const adoptCatalog = useCallback((cache: CatalogCacheRecord): void => {
    if (mounted.current) setSaved((current) => (current === null ? current : { ...current, catalog: cache }));
  }, []);

  const keyed = keysLoaded ? PROVIDERS.filter((provider) => vault.hasKey(provider)) : [];
  const catalog = buildModelCatalog(keyed, readCachedModelLists(saved?.catalog ?? null));
  const { options, value } = buildEnhancerOptions({ keyed, catalog, stored: saved?.enhancer ?? null });
  return { loaded: keysLoaded && saved !== null, keyed, options, value, saveError, updatedAt: saved?.catalog?.fetchedAt ?? null, choose, adoptCatalog };
}

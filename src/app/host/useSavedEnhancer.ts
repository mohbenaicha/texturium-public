import { useEffect, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { GenerateState } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';

/**
 * Settings R7: puts the saved prompt-enhancer choice on the Generate panel once the panel's model list is ready.
 * `applied` turns true after that, so the panel is not shown (and Generate cannot run) with an older choice.
 */
export function useSavedEnhancer(store: Pick<ProjectStore, 'loadAppSettings'>, panel: StoreApi<GenerateState>, ready: boolean): { applied: boolean } {
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void store
      .loadAppSettings()
      .then((settings) => settings.enhancer)
      .catch(() => null) // unreadable settings leave Automatic
      .then((enhancer) => {
        if (cancelled) return;
        panel.getState().setEnhancer(enhancer);
        setApplied(true);
      });
    return () => {
      cancelled = true;
    };
  }, [store, panel, ready]);

  return { applied };
}

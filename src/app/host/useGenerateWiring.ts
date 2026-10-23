import { generateStore } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import { useAppBackends } from '../backends/AppBackendsProvider';
import { useGenerateHost, type GenerateHost, type GenerateHostOptions } from './useGenerateHost';
import { useGeneratePanelFeed } from './useGeneratePanelFeed';
import { useGenerateSettingsSync } from './useGenerateSettingsSync';
import { useSavedEnhancer } from './useSavedEnhancer';

export interface GenerateWiringOptions extends Omit<GenerateHostOptions, 'store' | 'panel' | 'backends'> {
  store: ProjectStore;
  reportFull: Parameters<typeof useGenerateSettingsSync>[0]['onFull'];
}

export interface GenerateWiring {
  panel: GenerateHost; // the props of the Generate panel
  ready: boolean; // the project's Generate settings are seeded and the saved enhancer is applied: the panel may be shown
  settingsFailure: string | null;
}

/** Feeds the Generate panel (keys, model lists, saved enhancer, project settings) and builds its host for one open project. */
export function useGenerateWiring({ reportFull, ...options }: GenerateWiringOptions): GenerateWiring {
  const { store, projectId, viewport, canWrite } = options;
  const backends = useAppBackends();
  const feed = useGeneratePanelFeed({ keys: backends.keys, keysLoaded: backends.keysLoaded, panel: generateStore, maxTextureSize: viewport?.renderer.capabilities.maxTextureSize ?? null, discover: backends.discoverModels });
  const savedEnhancer = useSavedEnhancer(store, generateStore, feed.ready);
  const settingsSync = useGenerateSettingsSync({ store, projectId, panel: generateStore, ready: feed.ready, canWrite, onFull: reportFull });
  const panel = useGenerateHost({ ...options, panel: generateStore, backends });
  return { panel, ready: settingsSync.seeded && savedEnhancer.applied, settingsFailure: settingsSync.failure };
}

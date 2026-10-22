import { createImageGenerator, createPromptEnhancer } from '../../generation';
import { createIndexedDbVaultStorage } from '../../keys';
import type { AppBackends } from './appBackends';

/** The real providers (browser fetch) and the key vault in this browser's IndexedDB. */
export function createBrowserBackends(): AppBackends {
  return {
    createImageGenerator: (provider) => createImageGenerator(provider),
    createPromptEnhancer: (provider) => createPromptEnhancer(provider),
    vaultStorage: createIndexedDbVaultStorage(),
  };
}

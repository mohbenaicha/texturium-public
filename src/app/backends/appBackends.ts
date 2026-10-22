import type { ImageGenerator, PromptEnhancer } from '../../generation';
import type { KeyVault, Provider, VaultStorage } from '../../keys';

/** What the app is started with (generate R21): the provider adapters and where the key vault lives. A test passes fakes; there is no other switch. */
export interface AppBackends {
  createImageGenerator: (provider: Provider) => ImageGenerator;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  vaultStorage: VaultStorage;
  kdfIterations?: number;
}

/** What the views read through `useAppBackends`: the same factories and the one key vault the provider built. */
export interface ResolvedBackends {
  createImageGenerator: AppBackends['createImageGenerator'];
  createPromptEnhancer: AppBackends['createPromptEnhancer'];
  keys: KeyVault;
  keysLoaded: boolean; // the stored vault has been read once, so `keys.hasKey` can be trusted while it is locked
}

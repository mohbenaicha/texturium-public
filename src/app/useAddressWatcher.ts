import { useAddressWatcher as useShellAddressWatcher, type StartupStore } from '../shell';
import { router, type Route } from './router';
import type { StartupDecision } from './startup';

/** The route the address stands for in the projection app, kept up to date as it changes (projects R5, R6, R15). */
export function useAddressWatcher(store: StartupStore, initial: StartupDecision): { route: Route; notice: StartupDecision['notice']; dismissNotice(): void } {
  return useShellAddressWatcher(store, initial, router);
}

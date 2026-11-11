import { decideStartup as decideShellStartup, type StartupDecision as ShellStartupDecision, type StartupStore } from '../shell';
import { router, type SettingsSection } from './router';

export type StartupDecision = ShellStartupDecision<SettingsSection>;

/** Where the projection app lands at start (projects R5, R6, R15), by its own address scheme. */
export const decideStartup = (hash: string, store: StartupStore): Promise<StartupDecision> => decideShellStartup(hash, store, router);

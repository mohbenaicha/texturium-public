import { useStore, type StoreApi } from 'zustand';
import type { ModeState } from '../modeStore';

// Reads one value of a mode store (the shared one in the app, a fresh one in tests); the selector must return a value that only changes when it does.
export function useModeSelector<T>(store: StoreApi<ModeState>, select: (state: ModeState) => T): T {
  return useStore(store, select);
}

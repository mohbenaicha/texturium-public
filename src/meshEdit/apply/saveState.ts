import { createStore, type StoreApi } from 'zustand';

export type SavePhase = 'idle' | 'saving' | 'failed';

/** R33: whether the applied edits are being stored, or storing failed and the person has to choose. Outside the edit mode's own store, which is reset when the mode closes. */
export interface MeshEditSaveState {
  phase: SavePhase;
  message: string | null; // why storing failed, while phase is 'failed'
  begin: () => void;
  fail: (message: string) => void;
  retry: () => void;
  finish: () => void;
}

export const createMeshEditSaveStore = (): StoreApi<MeshEditSaveState> =>
  createStore<MeshEditSaveState>()((set) => ({
    phase: 'idle',
    message: null,
    begin: () => set({ phase: 'saving', message: null }),
    fail: (message) => set({ phase: 'failed', message }),
    retry: () => set({ phase: 'saving', message: null }),
    finish: () => set({ phase: 'idle', message: null }),
  }));

export const meshEditSaveStore = createMeshEditSaveStore();

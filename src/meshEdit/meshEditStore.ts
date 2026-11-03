import { createStore, type StoreApi } from 'zustand';
import { IDLE, type TransformOperation, type TransformState } from './model/keyboardTransform';
import type { SelectionShape } from './model/shapeMask';

export type SelectTool = 'box' | 'lasso';

export interface MeshEditNotice {
  kind: 'info' | 'error';
  text: string;
}

export interface EditCounts {
  selected: number;
  canUndo: boolean;
  canRedo: boolean;
  hasChanges: boolean;
}

/** What the toolbar and the hint line show; the session and the viewport own everything else. R5: none of it is kept when the mode closes. */
export interface MeshEditState extends EditCounts {
  tool: SelectTool;
  gizmo: TransformOperation; // the gizmo mode: the toolbar's Move / Rotate / Scale, then the last of G, S, R pressed
  transform: TransformState; // the keyboard transform (R15)
  shape: SelectionShape | null; // the box or lasso being drawn (R7)
  notice: MeshEditNotice | null; // the last merge report or refusal (R19, R21)
  locked: boolean; // Apply or Restore original is running: the pointer and the keys do nothing (R4, R25)
  exitRequests: number; // how many times Esc asked to apply and close the mode (R9); the view answers each one
  setLocked: (locked: boolean) => void;
  requestExit: () => void;
  setTool: (tool: SelectTool) => void;
  setGizmo: (gizmo: TransformOperation) => void;
  setTransform: (transform: TransformState) => void;
  setShape: (shape: SelectionShape | null) => void;
  setCounts: (counts: EditCounts) => void;
  setNotice: (notice: MeshEditNotice | null) => void;
  reset: () => void;
}

const INITIAL = {
  tool: 'box' as SelectTool,
  gizmo: 'move' as TransformOperation,
  transform: IDLE,
  shape: null,
  notice: null,
  locked: false,
  exitRequests: 0,
  selected: 0,
  canUndo: false,
  canRedo: false,
  hasChanges: false,
};

export const createMeshEditStore = (): StoreApi<MeshEditState> =>
  createStore<MeshEditState>()((set) => ({
    ...INITIAL,
    setLocked: (locked) => set({ locked }),
    requestExit: () => set((state) => ({ exitRequests: state.exitRequests + 1 })),
    setTool: (tool) => set({ tool }),
    setGizmo: (gizmo) => set({ gizmo }),
    setTransform: (transform) => set({ transform }),
    setShape: (shape) => set({ shape }),
    setCounts: (counts) => set(counts),
    setNotice: (notice) => set({ notice }),
    reset: () => set(INITIAL),
  }));

export const meshEditStore = createMeshEditStore();

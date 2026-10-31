import { createStore } from 'zustand';

export type Mode = 'brush' | 'layer';
export type Operation = 'add' | 'remove' | 'equalize' | 'restore';

export const LAYER_COUNT = 6;

export interface BrushSettings {
  sizePx: number;
  strength: number; // 1-100
  softness: number; // 0-1; the engine gets hardness = 1 - softness
}

export interface Flash {
  layer: number;
  remaining: number;
}

export interface FlashRequest {
  layer: number;
  id: number; // each request is a new one, so asking for the same layer again flashes again
}

export interface ModeState {
  mode: Mode;
  operation: Operation;
  activeLayers: boolean[];
  brush: BrushSettings;
  debugOn: boolean;
  flashing: Flash | null;
  flashRequest: FlashRequest | null; // the layer a click asked to flash (R19); the view carries it out
  enterSet: (activeLayers: boolean[]) => void;
  toggleMode: () => void;
  selectOperation: (operation: Operation) => boolean;
  setActiveLayers: (flags: boolean[]) => void;
  toggleLayerActive: (layer: number) => void;
  setBrush: (patch: Partial<BrushSettings>) => void;
  setDebugOn: (on: boolean) => void;
  setFlashing: (flash: Flash | null) => void;
  requestFlash: (layer: number) => void;
}

const DEFAULT_BRUSH: BrushSettings = { sizePx: 60, strength: 50, softness: 0.5 };
const NO_LAYERS = (): boolean[] => new Array<boolean>(LAYER_COUNT).fill(false);

const isLayerIndex = (layer: number): boolean => Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT;
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

// R9: the operation that goes with the other mode's toggle. Layer mode has Add/Remove (stored as add) and Equalize only, so Remove
// becomes Add and Restore becomes Equalize; going back to Brush keeps what Layer mode holds, which Brush mode also has.
export function carryOperation(operation: Operation, toMode: Mode): Operation {
  if (toMode === 'brush') return operation;
  return operation === 'remove' ? 'add' : operation === 'restore' ? 'equalize' : operation;
}

// R9: S (Remove) and R (Restore) are inactive in Layer mode.
export function isOperationAvailable(mode: Mode, operation: Operation): boolean {
  return mode === 'brush' || operation === 'add' || operation === 'equalize';
}

// R11: what a Layer-mode drag does: Add and Remove are one segment (the drag direction decides), Equalize is the other.
export function layerOperation(state: Pick<ModeState, 'operation'>): 'add-remove' | 'equalize' {
  return state.operation === 'add' || state.operation === 'remove' ? 'add-remove' : 'equalize';
}

function readBrushPatch(current: BrushSettings, patch: Partial<BrushSettings>): BrushSettings {
  const next = { ...current };
  if (patch.sizePx !== undefined && Number.isFinite(patch.sizePx)) next.sizePx = Math.max(1, patch.sizePx);
  if (patch.strength !== undefined && Number.isFinite(patch.strength)) next.strength = clamp(patch.strength, 1, 100);
  if (patch.softness !== undefined && Number.isFinite(patch.softness)) next.softness = clamp(patch.softness, 0, 1);
  return next;
}

// R5-R9, R27: the UI state of projection mode. Nothing here is saved; weights and brush maps stay in the engine session.
export const createModeStore = () =>
  createStore<ModeState>((set, get) => ({
    mode: 'brush',
    operation: 'add',
    activeLayers: NO_LAYERS(),
    brush: { ...DEFAULT_BRUSH },
    debugOn: false,
    flashing: null,
    flashRequest: null,

    enterSet: (activeLayers) => {
      if (activeLayers.length !== LAYER_COUNT) return;
      set({ mode: 'brush', operation: 'add', activeLayers: [...activeLayers], brush: { ...DEFAULT_BRUSH }, debugOn: false, flashing: null });
    },

    toggleMode: () => {
      const { mode, operation } = get();
      const next: Mode = mode === 'brush' ? 'layer' : 'brush';
      set({ mode: next, operation: carryOperation(operation, next) });
    },

    selectOperation: (operation) => {
      if (!isOperationAvailable(get().mode, operation)) return false;
      set({ operation });
      return true;
    },

    setActiveLayers: (flags) => {
      if (flags.length === LAYER_COUNT) set({ activeLayers: [...flags] });
    },

    toggleLayerActive: (layer) => {
      if (!isLayerIndex(layer)) return;
      set({ activeLayers: get().activeLayers.map((active, i) => (i === layer ? !active : active)) });
    },

    setBrush: (patch) => set({ brush: readBrushPatch(get().brush, patch) }),
    setDebugOn: (debugOn) => set({ debugOn }),
    setFlashing: (flashing) => set({ flashing }),
    requestFlash: (layer) => {
      if (!isLayerIndex(layer)) return;
      set({ flashRequest: { layer, id: (get().flashRequest?.id ?? 0) + 1 } });
    },
  }));

export const modeStore = createModeStore();

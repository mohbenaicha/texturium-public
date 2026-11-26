import { createStore } from 'zustand';
import { DEFAULT_MAX_ANGLE_DEG, MAX_ANGLE_RANGE_DEG, type SetKind } from '../engine';
import { MODE_AVAILABILITY } from './modeAvailability';

export type Mode = 'brush' | 'layer';
export type Operation = 'add' | 'remove' | 'equalize' | 'restore';

export const LAYER_COUNT = 6;

export interface BrushSettings {
  sizePx: number;
  strength: number; // 1-100
  softness: number; // 0-1; the engine gets hardness = 1 - softness
  maxAngleDeg: number; // R38 (engine R59): new strokes only, 10 to 90; 90 adds no limit
}

export interface FlashRequest {
  layer: number;
  id: number; // each request is a new one, so asking for the same layer again flashes again
}

export interface ModeState {
  kind: SetKind; // the kind of the set that is open (mask-mode R1): what the toolbar, keys and layer toggles allow come from it
  mode: Mode;
  operation: Operation;
  activeLayers: boolean[];
  brush: BrushSettings;
  debugOn: boolean;
  flashRequest: FlashRequest | null; // the layer a key or click just switched and asked to flash (R16, R17, R19, `pressLayer`); the view carries it out
  enterSet: (activeLayers: boolean[], kind?: SetKind) => void;
  toggleMode: () => void;
  selectOperation: (operation: Operation) => boolean;
  setActiveLayers: (flags: boolean[]) => void;
  toggleLayerActive: (layer: number) => void;
  setBrush: (patch: Partial<BrushSettings>) => void;
  setDebugOn: (on: boolean) => void;
  requestFlash: (layer: number) => void;
}

const DEFAULT_BRUSH: BrushSettings = { sizePx: 60, strength: 50, softness: 0.5, maxAngleDeg: DEFAULT_MAX_ANGLE_DEG };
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
  if (patch.maxAngleDeg !== undefined && Number.isFinite(patch.maxAngleDeg)) next.maxAngleDeg = clamp(patch.maxAngleDeg, MAX_ANGLE_RANGE_DEG.min, MAX_ANGLE_RANGE_DEG.max);
  return next;
}

// R5-R9, R27: the UI state of projection mode. Nothing here is saved; weights and brush maps stay in the engine session.
export const createModeStore = () =>
  createStore<ModeState>((set, get) => ({
    kind: 'albedo',
    mode: 'brush',
    operation: 'add',
    activeLayers: NO_LAYERS(),
    brush: { ...DEFAULT_BRUSH },
    debugOn: false,
    flashRequest: null,

    enterSet: (activeLayers, kind = 'albedo') => {
      if (activeLayers.length !== LAYER_COUNT) return;
      set({ kind, mode: 'brush', operation: 'add', activeLayers: [...activeLayers], brush: { ...DEFAULT_BRUSH }, debugOn: false });
    },

    toggleMode: () => {
      const { mode, operation, kind } = get();
      const next: Mode = mode === 'brush' ? 'layer' : 'brush';
      const carried = carryOperation(operation, next);
      // mask-mode R6: Layer mode of a mask set has no Equalize, so what would have become Equalize stays Add.
      const allowed = next === 'brush' || MODE_AVAILABILITY[kind].layerOperations.includes(layerOperation({ operation: carried }));
      set({ mode: next, operation: allowed ? carried : 'add' });
    },

    selectOperation: (operation) => {
      const { mode, kind } = get();
      if (!isOperationAvailable(mode, operation) || !MODE_AVAILABILITY[kind].operations.includes(operation)) return false;
      set({ operation });
      return true;
    },

    setActiveLayers: (flags) => {
      if (flags.length === LAYER_COUNT) set({ activeLayers: [...flags] });
    },

    toggleLayerActive: (layer) => {
      if (!isLayerIndex(layer)) return;
      if (MODE_AVAILABILITY[get().kind].maxActiveLayers === 1) {
        set({ activeLayers: get().activeLayers.map((_, i) => i === layer) }); // mask-mode R2: the chosen layer is the only active one, and choosing the active one keeps it
        return;
      }
      set({ activeLayers: get().activeLayers.map((active, i) => (i === layer ? !active : active)) });
    },

    setBrush: (patch) => set({ brush: readBrushPatch(get().brush, patch) }),
    setDebugOn: (debugOn) => set({ debugOn }),
    requestFlash: (layer) => {
      if (!isLayerIndex(layer)) return;
      set({ flashRequest: { layer, id: (get().flashRequest?.id ?? 0) + 1 } });
    },
  }));

export const modeStore = createModeStore();

import type { SetKind } from '../engine';
import type { Operation } from './modeStore';

/** What the toolbar, the keys and the drags offer for one kind of set. The engine knows none of it (mask-mode R5, R7; architecture "kind policy"). */
export interface ModeAvailability {
  operations: readonly Operation[]; // the Brush-mode operations
  layerOperations: readonly ('add-remove' | 'equalize')[]; // the Layer-mode drag operations
  brushControls: { strength: boolean; softness: boolean }; // false: fixed at 100% and 0%, drawn disabled, Alt/Shift drags inert
  maxActiveLayers: number; // the same number the engine's policy holds, so the store can follow the session without asking it
}

/** The tooltip of every disabled control in a mask set (mask-mode R5). */
export const NOT_USED_FOR_MASKS = 'Not used for masks.';

export const MODE_AVAILABILITY: Readonly<Record<SetKind, ModeAvailability>> = {
  albedo: { operations: ['add', 'remove', 'equalize', 'restore'], layerOperations: ['add-remove', 'equalize'], brushControls: { strength: true, softness: true }, maxActiveLayers: 6 },
  mask: { operations: ['add', 'restore'], layerOperations: ['add-remove'], brushControls: { strength: false, softness: false }, maxActiveLayers: 1 },
};

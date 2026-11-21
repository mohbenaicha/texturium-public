import { describe, expect, it } from 'vitest';
import { SET_KIND_POLICY } from '../../../src/projection/engine/session/setPolicy';
import { MODE_AVAILABILITY, NOT_USED_FOR_MASKS } from '../../../src/projection/mode/modeAvailability';

describe('MODE_AVAILABILITY (mask-mode R5, R7)', () => {
  it('mask-mode R5 a mask set offers Add and Restore, the Add/Remove drag, no strength or softness, one active layer', () => {
    expect(MODE_AVAILABILITY.mask).toEqual({ operations: ['add', 'restore'], layerOperations: ['add-remove'], brushControls: { strength: false, softness: false }, maxActiveLayers: 1 });
    expect(NOT_USED_FOR_MASKS).toBe('Not used for masks.');
  });

  it('mask-mode R1 an albedo set keeps everything it had before masks existed', () => {
    expect(MODE_AVAILABILITY.albedo.operations).toEqual(['add', 'remove', 'equalize', 'restore']);
    expect(MODE_AVAILABILITY.albedo.layerOperations).toEqual(['add-remove', 'equalize']);
    expect(MODE_AVAILABILITY.albedo.brushControls).toEqual({ strength: true, softness: true });
  });

  it('mask-mode R2 the mode table and the engine policy agree on how many layers a kind may have active', () => {
    expect(MODE_AVAILABILITY.albedo.maxActiveLayers).toBe(SET_KIND_POLICY.albedo.maxActiveLayers);
    expect(MODE_AVAILABILITY.mask.maxActiveLayers).toBe(SET_KIND_POLICY.mask.maxActiveLayers);
  });
});

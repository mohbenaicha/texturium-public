import { describe, expect, it } from 'vitest';
import { buildAuxSelection, buildSelectionOptions } from '../../../src/app/generate/captureCustomSheets';
import { DEFAULT_SELECTION_OPTIONS } from '../../../src/projection/engine';

const settings = { provider: 'openai' as const, modelId: 'm', resolutionKey: '1K' as const, quality: null };

describe('captureCustomSheets selection (custom-cameras R26)', () => {
  it('R26 with no auxiliary views the selection takes none', () => {
    expect(buildAuxSelection(false)).toEqual({ stopRule: 'count', count: 0, maxAux: 0 });
    expect(buildSelectionOptions({ sheets: [{ cameras: [2, 0], settings }], aux: null })).toEqual({ ...DEFAULT_SELECTION_OPTIONS, enabledCores: [0, 2], stopRule: 'count', count: 0, maxAux: 0 });
  });

  it('R26 with an auxiliary sheet the selection takes 10 to 20', () => {
    expect(buildAuxSelection(true)).toEqual({ maxAux: 20, minAux: 10 });
    expect(buildSelectionOptions({ sheets: [], aux: { settings } })).toEqual({ ...DEFAULT_SELECTION_OPTIONS, enabledCores: [], maxAux: 20, minAux: 10 });
  });
});

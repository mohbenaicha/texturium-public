import { describe, expect, it } from 'vitest';
import { LAYER_NAMES } from '../../../src/projection/mode/layerNames';

describe('LAYER_NAMES', () => {
  it('mode R4 names the six layers Front, Right, Back, Left, Top, Bottom in layer order', () => {
    expect(LAYER_NAMES).toEqual(['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom']);
  });
});

// P4-S2 (S2.4), normal-reauthor R13: only a height base has a Sharpness.
import { describe, expect, it } from 'vitest';
import { paramsForBaseKind } from '../../src/normalRecipe/clampReauthorParams';

const params = { slopeDeg: 50, seamRadius: 2, seamFlatten: 40, sharpness: 0.5 };

describe('S2.4 paramsForBaseKind', () => {
  it('normal-reauthor R13 a height base keeps the params as they are, the same object', () => {
    expect(paramsForBaseKind(params, 'height')).toBe(params);
    expect(params.sharpness).toBe(0.5);
  });

  it.each(['normal', undefined] as const)('normal-reauthor R13 a base of kind %s has no Sharpness and keeps the other fields', (kind) => {
    expect(paramsForBaseKind(params, kind)).toEqual({ slopeDeg: 50, seamRadius: 2, seamFlatten: 40, sharpness: 0 });
    expect(params.sharpness).toBe(0.5);
  });
});

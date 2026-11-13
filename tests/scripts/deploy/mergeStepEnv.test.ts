import { describe, expect, it } from 'vitest';
import { mergeStepEnv } from '../../../scripts/deploy/mergeStepEnv';

describe('merging a step environment over the process environment (deploy R3)', () => {
  it('R3 an override replaces a variable that differs only in case', () => {
    const merged = mergeStepEnv({ cf_api_key: 'old-key', PATH: 'p' }, { CF_API_KEY: '' });
    expect(Object.keys(merged).filter((name) => name.toUpperCase() === 'CF_API_KEY')).toEqual(['CF_API_KEY']);
    expect(merged['CF_API_KEY']).toBe('');
    expect(merged['PATH']).toBe('p');
  });

  it('R3 an override of undefined removes the variable, whatever its case', () => {
    const merged = mergeStepEnv({ cf_api_key: 'old-key', PATH: 'p' }, { CF_API_KEY: undefined });
    expect(Object.keys(merged).map((name) => name.toUpperCase())).not.toContain('CF_API_KEY');
    expect(merged['PATH']).toBe('p');
  });

  it('R3 leaves other variables alone and adds new ones', () => {
    expect(mergeStepEnv({ A: '1' }, { B: '2' })).toEqual({ A: '1', B: '2' });
  });

  it('R3 returns the process variables unchanged when there are no overrides', () => {
    expect(mergeStepEnv({ A: '1' }, undefined)).toEqual({ A: '1' });
  });
});

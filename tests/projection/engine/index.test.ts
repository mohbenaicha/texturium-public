import { describe, expect, it } from 'vitest';
import * as engine from '../../../src/projection/engine/index';

describe('projection engine entry point', () => {
  it('T0 loads as a module with no side effects', () => {
    expect(typeof engine).toBe('object');
  });
});

import { describe, expect, it } from 'vitest';
import { engineFailure } from '../../../src/projection/engine/errors';

describe('engineFailure', () => {
  it('engine R34 carries the code and message, and the cause text as detail only when there is one', () => {
    expect(engineFailure('internal', 'x')).toEqual({ ok: false, error: { code: 'internal', message: 'x' } });
    expect(engineFailure('internal', 'x', new Error('boom')).error.detail).toBe('boom');
    expect(engineFailure('internal', 'x', 'text').error.detail).toBe('text');
  });

  it('engine R34 keeps the given code, so a refusal such as session-active reaches the caller unchanged', () => {
    expect(engineFailure('session-active', 'busy').error.code).toBe('session-active');
  });

  it('engine R34 a falsy cause still produces detail text; only an undefined cause leaves it out', () => {
    expect(engineFailure('internal', 'x', 0).error.detail).toBe('0');
    expect(engineFailure('internal', 'x', '').error.detail).toBe('');
    expect('detail' in engineFailure('internal', 'x', undefined).error).toBe(false);
  });
});

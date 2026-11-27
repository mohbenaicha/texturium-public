import { describe, expect, it, vi } from 'vitest';
import { resolveRunKey } from '../../../src/app/generate/resolveRunKey';
import type { KeyError } from '../../../src/keys';
import { resolved } from '../../keys/fakeResolveKey';

const signal = new AbortController().signal;
const refusing = (code: KeyError['code']) => ({ resolveKey: async () => ({ ok: false as const, error: { code, message: `vault says ${code}` } }) });

describe('resolveRunKey', () => {
  it('generate R14: gives the key of the asked provider, passing the signal on', async () => {
    const resolveKey = vi.fn(async () => resolved('key-0123456789'));
    expect(await resolveRunKey({ resolveKey }, 'openai', signal)).toEqual({ ok: true, value: 'key-0123456789' });
    expect(resolveKey).toHaveBeenCalledWith('openai', signal);
  });

  it('generate R14: no saved keys says which key to add', async () => {
    expect(await resolveRunKey(refusing('vault-missing'), 'gemini', signal)).toEqual({ ok: false, error: { category: 'auth', retryable: false, message: 'Add a Gemini key in Settings.' } });
  });

  it('generate R19: a cancelled password prompt is a cancel with the vault message', async () => {
    expect(await resolveRunKey(refusing('password-cancelled'), 'gemini', signal)).toEqual({ ok: false, error: { category: 'aborted', retryable: false, message: 'vault says password-cancelled' } });
  });
});

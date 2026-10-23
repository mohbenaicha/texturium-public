import { describe, expect, it } from 'vitest';
import { createBrowserBackends } from '../../../src/app/backends/createBrowserBackends';

describe('createBrowserBackends', () => {
  it('generate R21 it builds a real image generator and prompt enhancer for each provider, without any flag', () => {
    const backends = createBrowserBackends();
    for (const provider of ['gemini', 'openai'] as const) {
      expect(typeof backends.createImageGenerator(provider).generate).toBe('function');
      expect(typeof backends.createPromptEnhancer(provider).enhance).toBe('function');
    }
  });

  it('generate R21 it hands out a vault storage and builds a new one each call', () => {
    const first = createBrowserBackends();
    const second = createBrowserBackends();
    expect(first.vaultStorage).toBeDefined();
    expect(first.vaultStorage).not.toBe(second.vaultStorage);
  });
});

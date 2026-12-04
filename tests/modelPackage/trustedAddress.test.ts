import { describe, expect, it } from 'vitest';
import { isTrustedAddress } from '../../src/modelPackage/trustedAddress';

describe('isTrustedAddress (upscale R3)', () => {
  it('TestR3_https_on_a_trusted_host_or_its_subdomain_is_trusted', () => {
    expect(isTrustedAddress('https://huggingface.co/a')).toBe(true);
    expect(isTrustedAddress('https://cas.hf.co/a')).toBe(true);
    expect(isTrustedAddress('https://cdn.jsdelivr.net/a')).toBe(true);
  });

  it('TestR3_other_hosts_http_and_nonsense_are_refused', () => {
    expect(isTrustedAddress('https://evil-huggingface.co/a')).toBe(false);
    expect(isTrustedAddress('http://huggingface.co/a')).toBe(false);
    expect(isTrustedAddress('not an address')).toBe(false);
  });
});

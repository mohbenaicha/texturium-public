/** Masks-package R3: the hosts a downloaded package may come from; a host matches itself and its subdomains. */
const TRUSTED_HOSTS = ['huggingface.co', 'hf.co', 'cdn.jsdelivr.net'];

/** Masks-package R3: true for an https address on one of the trusted hosts (after redirects too). */
export function isTrustedAddress(address: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(address);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return TRUSTED_HOSTS.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
}

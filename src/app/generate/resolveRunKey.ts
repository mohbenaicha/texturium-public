import type { RunError } from '../../generation';
import type { Provider, ProviderKeySource } from '../../keys';
import { runErrorFromKey, runErrorKeyMissing } from '../generateRunErrors';

// R14, R19: a provider's key for one request, or the run error that says why there is none (not saved, or the vault refused).
export async function resolveRunKey(keys: Pick<ProviderKeySource, 'resolveKey'>, provider: Provider, signal: AbortSignal): Promise<{ ok: true; value: string } | { ok: false; error: RunError }> {
  const resolved = await keys.resolveKey(provider, signal);
  if (resolved.ok) return resolved;
  return { ok: false, error: resolved.error.code === 'vault-missing' ? runErrorKeyMissing(provider) : runErrorFromKey(resolved.error) };
}

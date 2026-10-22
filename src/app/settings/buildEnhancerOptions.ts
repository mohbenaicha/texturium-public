import type { EnhancerChoice, ModelCatalog } from '../../generation';
import { PROVIDERS, type Provider } from '../../keys';
import type { SelectOption } from '../../ui-kit';
import { PROVIDER_NAMES } from './providerNames';

export const AUTOMATIC_ENHANCER: SelectOption = { value: '', label: 'Automatic' };

/** The option value of an enhancer choice: '<provider>:<modelId>'. */
export const enhancerValue = (choice: EnhancerChoice): string => `${choice.provider}:${choice.modelId}`;

export function parseEnhancerValue(value: string): EnhancerChoice | null {
  const separator = value.indexOf(':');
  if (separator < 0) return null;
  return { provider: value.slice(0, separator) as Provider, modelId: value.slice(separator + 1) };
}

/** Settings R5: Automatic, then the vision-text models of the keyed providers; a stored choice outside the list is appended and kept selected. */
export function buildEnhancerOptions(input: { keyed: readonly Provider[]; catalog: ModelCatalog; stored: EnhancerChoice | null }): { options: SelectOption[]; value: string } {
  const options: SelectOption[] = [AUTOMATIC_ENHANCER];
  for (const provider of PROVIDERS) {
    if (!input.keyed.includes(provider)) continue;
    for (const model of input.catalog[provider]) {
      if (model.role !== 'vision-text') continue;
      options.push({ value: `${provider}:${model.id}`, label: `${PROVIDER_NAMES[provider]} · ${model.displayName}${model.verified ? '' : ' (unverified)'}` });
    }
  }
  if (input.stored === null) return { options, value: AUTOMATIC_ENHANCER.value };
  const value = enhancerValue(input.stored);
  if (!options.some((option) => option.value === value)) options.push({ value, label: `${input.stored.modelId} (not in the list)` });
  return { options, value };
}

import type { EnhancerChoice, PromptEnhancer, RunError } from '../../generation';
import { buildMaskDescribeText, MASK_COMPONENT_LIMITS, type ExistingMaterial } from '../../generation/masks/maskPrompts';
import type { Provider, ProviderKeySource } from '../../keys';
import { runDescribeStep, type Component, type StepOutcome } from '../../materialMasks';
import type { ProjectStore } from '../../projects/ProjectStore';
import { runErrorCancelled, runErrorFromProvider } from '../generateRunErrors';
import { pickComponentIds } from './pickComponentIds';
import { resolveRunKey } from './resolveRunKey';

const NO_USABLE_LIST = 'The describe model did not return a usable list of components.';

interface DescribeInputs {
  projectId: string;
  prompt: string; // "Describe the materials (optional)"
  describe: EnhancerChoice; // the describe model
  describeLevel: string | null;
  replaceCurrent?: boolean; // mask-mode R25
}

interface DescribeDeps {
  keys: Pick<ProviderKeySource, 'resolveKey'>;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  store: Pick<ProjectStore, 'loadProject'>;
  signal: AbortSignal;
}

/** What the describe step leaves in a run's checkpoint. */
interface DescribedComponents {
  components?: Component[];
  componentIds?: string[]; // one per component: a row's id when the describe step reused its name, else a fresh one (mask-generation R24)
}

type DescribeFailure = { ok: false; error: RunError };
const failure = (error: RunError): DescribeFailure => ({ ok: false, error });

// mask-generation R7, R14, R16: the describe call through the describe model, read and repaired by the mask core (at most 2 calls).
// Writes the components and their ids into `checkpoint`; `newId` gives the id of a component that reuses no row.
export async function describeMaterials(inputs: DescribeInputs, deps: DescribeDeps, sheet: Blob, checkpoint: DescribedComponents, newId: () => string): Promise<DescribeFailure | null> {
  const existing = await readExistingMaterials(inputs, deps.store);
  const { provider, modelId } = inputs.describe;
  let askFailure: RunError | null = null;
  const ask = async (text: string): Promise<StepOutcome<string>> => {
    const resolved = await resolveRunKey(deps.keys, provider, deps.signal);
    if (!resolved.ok) {
      askFailure = resolved.error;
      return { ok: false, message: askFailure.message };
    }
    const answer = await deps.createPromptEnhancer(provider).enhance({ model: modelId, prompt: text, image: sheet, level: inputs.describeLevel }, { apiKey: resolved.value, signal: deps.signal });
    if (!answer.ok) {
      askFailure = { ...runErrorFromProvider(answer.error), message: `Describe step: ${answer.error.message}` };
      return { ok: false, message: askFailure.message };
    }
    return { ok: true, value: answer.value };
  };
  const described = await runDescribeStep({ ask, userText: inputs.prompt, signal: deps.signal, limits: MASK_COMPONENT_LIMITS, instruction: buildMaskDescribeText('', existing) });
  if (deps.signal.aborted) return failure(runErrorCancelled());
  if (!described.ok) return failure(askFailure ?? { category: 'validation', retryable: true, message: described.message === NO_USABLE_LIST ? NO_USABLE_LIST : described.message });
  checkpoint.components = described.value.map((component) => ({ name: component.name, description: component.description, location: component.location }));
  checkpoint.componentIds = pickComponentIds(checkpoint.components, existing, newId); // R24: kept with the components, so a Retry does not change them
  return null;
}

// mask-generation R24: the rows of the project's masks, when there are some and Replace current masks is off; a record that cannot be read gives none and never fails the run.
async function readExistingMaterials(inputs: Pick<DescribeInputs, 'projectId' | 'replaceCurrent'>, store: DescribeDeps['store']): Promise<ExistingMaterial[]> {
  if (inputs.replaceCurrent === true) return [];
  try {
    const loaded = await store.loadProject(inputs.projectId);
    const masks = loaded.ok ? loaded.value.masks : undefined;
    if (masks === undefined) return [];
    return masks.core.rows.map((row, label) => ({ id: masks.componentIds[label]!, name: row.name, description: row.description, material: row.defaultMaterial }));
  } catch {
    return [];
  }
}

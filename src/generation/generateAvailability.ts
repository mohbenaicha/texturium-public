import type { Provider } from '../keys';
import { listCanvases } from './catalog/canvasRules';
import type { GenerateChannel } from './channels/describeChannelAvailability';
import { describeImageModelProblem } from './catalog/describeImageModelProblem';
import { findCatalogModel } from './catalog/findCatalogModel';
import type { ProviderModelRecord } from './catalog/modelTypes';
import { countUserReferenceSlots } from './catalog/referenceSlots';
import { countImages, describePlanProblem } from './custom/planEditing';
import type { CustomPlanRecord, SheetSettings } from './custom/planTypes';
import type { EnhancerChoice, GenerateMode, ModelCatalog, ReferenceImage, RunSlice, UnwrapState } from './generateStore';
import { describeMaskRunProblem } from './masks/describeMaskRunProblem';

/** What the Generate button's checks read; the store's state has all of it. */
export interface AvailabilityInput {
  hasModel: boolean;
  hasUvs: boolean;
  readOnly: boolean;
  setOpen: boolean;
  setBusy: boolean;
  normalPanelOpen: boolean;
  provider: Provider | null;
  modelId: string | null;
  catalog: ModelCatalog;
  hasKey: Record<Provider, boolean>;
  enhancer: EnhancerChoice | null;
  status: RunSlice['status'];
  unwrap: UnwrapState;
  mode: GenerateMode;
  customPlan: CustomPlanRecord | null;
  references: ReferenceImage[];
  channel?: GenerateChannel;
}

export interface GenerateAvailability {
  action: 'generate' | 'generate-uv';
  enabled: boolean;
  reason: string | null; // why the button is disabled; null when it is enabled
  imageCount?: number; // custom R1: how many images an enabled Generate (custom) requests, for the button's tooltip
}

const PROVIDER_NAME: Record<Provider, string> = { gemini: 'Gemini', openai: 'OpenAI', openrouter: 'OpenRouter' };

/** The models Automatic stands for, in order: GPT-6 Luna when an OpenAI key exists, else Gemini 3.8 Flash when a Gemini key exists. */
const AUTOMATIC_ENHANCERS: readonly EnhancerChoice[] = [
  { provider: 'openai', modelId: 'gpt-6-luna' },
  { provider: 'gemini', modelId: 'gemini-3.8-flash' },
];

// R8: the model that rewrites the prompt: the Settings choice, else (Automatic) GPT-6 Luna with an OpenAI key or Gemini 3.8 Flash with a Gemini key. Without key information the
// first verified vision-text model of the image provider. Null when there is none.
export function pickEnhancerModel(input: Pick<AvailabilityInput, 'enhancer' | 'provider' | 'catalog'> & { hasKey?: Record<Provider, boolean> }): EnhancerChoice | null {
  if (input.enhancer !== null) return input.enhancer;
  if (input.hasKey !== undefined) {
    const keys = input.hasKey;
    const catalog = input.catalog;
    const listed = (choice: EnhancerChoice): boolean => catalog[choice.provider].some((model: ProviderModelRecord) => model.id === choice.modelId && model.role === 'vision-text');
    return AUTOMATIC_ENHANCERS.find((choice) => keys[choice.provider] && listed(choice)) ?? null;
  }
  if (input.provider === null) return null;
  const fallback = input.catalog[input.provider].find((model: ProviderModelRecord) => model.role === 'vision-text' && model.verified);
  return fallback === undefined ? null : { provider: input.provider, modelId: fallback.id };
}

const blocked = (action: GenerateAvailability['action'], reason: string): GenerateAvailability => ({ action, enabled: false, reason });

// R6, R15: whether the Generate button works and, when not, one fixed sentence saying why. The first failing check wins.
export function describeGenerateAvailability(input: AvailabilityInput): GenerateAvailability {
  const busy = input.status === 'running';
  const action = input.hasUvs ? 'generate' : 'generate-uv';
  if (!input.hasModel) return blocked('generate', 'Load a 3D model first.');
  if (input.readOnly) return blocked(action, 'This project is open in another tab.');
  if (input.setOpen) return blocked(action, 'Exit projection mode first.');
  if (input.normalPanelOpen) return blocked(action, 'Close the normal panel first.'); // normal-reauthor R3
  if (input.setBusy) return blocked(action, 'Wait for the current task to finish.');
  // The unwrap sets hasUvs before the viewport shows the new model, so the button stays blocked until the whole unwrap is over.
  if (input.unwrap.status === 'running') return blocked(action, 'UVs are being generated.');
  return AVAILABILITY_BY_CHANNEL[input.channel ?? 'albedo'](input, busy);
}

export { describeImageModelProblem };

// The checks of each channel, behind the shared gates above.
const AVAILABILITY_BY_CHANNEL: Record<GenerateChannel, (input: AvailabilityInput, busy: boolean) => GenerateAvailability> = {
  albedo: describeAlbedoAvailability,
  normal: describeNormalAvailability,
  'metal-rough': describeMaskAvailability,
};

// R6, R15: a projection run needs UVs (without them the button is Generate UV), an image model or a custom plan, and a prompt enhancer.
function describeAlbedoAvailability(input: AvailabilityInput, busy: boolean): GenerateAvailability {
  if (!input.hasUvs) {
    return busy ? blocked('generate-uv', 'A request is already running.') : { action: 'generate-uv', enabled: true, reason: null };
  }
  const { provider, modelId } = input;
  if (input.mode === 'custom') return describeCustomAvailability(input, busy);
  if (provider === null || modelId === null) return blocked('generate', 'Choose an image model.');
  const modelProblem = describeImageModelProblem(input, provider, modelId);
  if (modelProblem !== null) return blocked('generate', modelProblem);
  const enhancerProblem = describeEnhancerProblem(input);
  if (enhancerProblem !== null) return blocked('generate', enhancerProblem);
  if (busy) return blocked('generate', 'A request is already running.');
  return { action: 'generate', enabled: true, reason: null };
}

// normal-map R4: the Normal run needs a listed model with its key; no prompt enhancer, atlas or UVs of its own (the source albedo is the picture).
function describeNormalAvailability(input: AvailabilityInput, busy: boolean): GenerateAvailability {
  const { provider, modelId } = input;
  if (provider === null || modelId === null) return blocked('generate', 'Choose an image model.');
  const modelProblem = describeImageModelProblem(input, provider, modelId);
  if (modelProblem !== null) return blocked('generate', modelProblem);
  if (busy) return blocked('generate', 'A request is already running.');
  return { action: 'generate', enabled: true, reason: null };
}

// mask-generation R1: a mask run needs a listed image model with its key and a describe model (Settings' enhancer model, else the automatic one) with its key.
// In Custom (R18) the image models are the plan's sheets', not the panel's.
function describeMaskAvailability(input: AvailabilityInput, busy: boolean): GenerateAvailability {
  const custom = input.mode === 'custom';
  const { provider, modelId } = input;
  if (!custom) {
    if (provider === null || modelId === null) return blocked('generate', 'Choose an image model.');
    const modelProblem = describeImageModelProblem(input, provider, modelId);
    if (modelProblem !== null) return blocked('generate', modelProblem);
  }
  const describeModel = pickEnhancerModel(input);
  const problem = describeMaskRunProblem({ channelAvailability: { enabled: true }, describeModel, keyPresent: describeModel !== null && input.hasKey[describeModel.provider] });
  if (problem !== null) return blocked('generate', problem);
  const customProblem = custom ? describeMaskPlanProblem(input) : null;
  if (customProblem !== null) return blocked('generate', customProblem);
  if (busy) return blocked('generate', 'A request is already running.');
  return custom ? { action: 'generate', enabled: true, reason: null, imageCount: input.customPlan!.sheets.length } : { action: 'generate', enabled: true, reason: null };
}

// mask-generation R18: Custom needs a confirmed plan whose every sheet has a camera, a listed, verified model with a key and a canvas. Every sheet is a lead (no
// reference images) and the aux sheet of a stored plan is not judged (R20).
function describeMaskPlanProblem(input: AvailabilityInput): string | null {
  const plan = input.customPlan;
  if (plan === null) return 'Set up the custom generation first.';
  return describePlanProblem({ ...plan, aux: null }, (settings) => describeSheetProblem(input, settings, true));
}

// R8, R20: why the prompt enhancer cannot be used right now, or null.
function describeEnhancerProblem(input: Pick<AvailabilityInput, 'enhancer' | 'provider' | 'catalog' | 'hasKey'>): string | null {
  const enhancer = pickEnhancerModel(input);
  if (enhancer === null) return 'Choose a prompt enhancer model in Settings.';
  if (!input.hasKey[enhancer.provider]) return `Add an ${PROVIDER_NAME[enhancer.provider]} key in Settings for the prompt enhancer.`;
  return null;
}

// Custom R7, R13: why one sheet's model cannot serve it, or null: the model and key (generate R19), a canvas at the sheet's resolution, and,
// for a follower, room for its snapshot and the lead's image.
export function describeSheetProblem(input: Pick<AvailabilityInput, 'catalog' | 'hasKey'>, settings: SheetSettings, isLead: boolean): string | null {
  const modelProblem = describeImageModelProblem(input, settings.provider, settings.modelId);
  if (modelProblem !== null) return modelProblem;
  const model = findCatalogModel(input.catalog, settings.provider, settings.modelId);
  if (model?.canvases === undefined || listCanvases(model.canvases, settings.resolutionKey).length === 0) return 'This image model offers no image size for custom generation. Choose another.';
  if (!isLead && model.maxReferenceImages !== undefined && model.maxReferenceImages < 2) return 'This image model takes too few reference images to follow the first image.';
  return null;
}

// Custom R13: the user's references must fit the lead sheet's model.
function describeLeadReferenceProblem(input: Pick<AvailabilityInput, 'catalog' | 'references'>, lead: SheetSettings): string | null {
  const room = countUserReferenceSlots(findCatalogModel(input.catalog, lead.provider, lead.modelId));
  return input.references.length > room ? `Too many reference images for image 1's model (${room} at most).` : null;
}

// Custom R1, R7, R13, R19: Generate (custom) needs a confirmed plan whose every sheet has a camera (the aux sheet none), a listed, verified model
// with a key and a canvas, and references that fit the lead's model.
function describeCustomAvailability(input: AvailabilityInput, busy: boolean): GenerateAvailability {
  const plan = input.customPlan;
  if (plan === null) return blocked('generate', 'Set up the custom generation first.');
  const planProblem = describePlanProblem(plan, (settings, isLead) => describeSheetProblem(input, settings, isLead));
  if (planProblem !== null) return blocked('generate', planProblem);
  const referenceProblem = describeLeadReferenceProblem(input, plan.sheets[0]!.settings); // the plan check above guarantees a first sheet
  if (referenceProblem !== null) return blocked('generate', referenceProblem);
  const enhancerProblem = describeEnhancerProblem(input);
  if (enhancerProblem !== null) return blocked('generate', enhancerProblem);
  if (busy) return blocked('generate', 'A request is already running.');
  return { action: 'generate', enabled: true, reason: null, imageCount: countImages(plan) };
}

import { createStore } from 'zustand';
import type { Provider } from '../keys';
import { DEFAULT_ATLAS_KEY, listAtlasSizes, type AtlasKey } from './catalog/atlasSizes';
import { DEFAULT_ATLAS_RENDER, type AtlasRender } from './atlasRender';
import type { AlbedoInForce, GenerateChannel } from './channels/describeChannelAvailability';
import type { RunStep } from './channels/runSteps';
import { isChannelAvailable, settleChannel } from './channels/settleChannel';
import type { NormalDetail } from './normal/detailLevels';
import type { EnhancerSnapshot } from './enhancerSnapshot';
import { findCatalogModel } from './catalog/findCatalogModel';
import { optionsForModel } from './catalog/optionsForModel';
import { NO_SELECTION, settleAtlasKey, settleChosenOrDefaultModel, settleSelection } from './catalog/settleSelection';
import type { ProviderModelRecord, ResolutionKey } from './catalog/modelTypes';
import type { CustomPlanRecord, NamedPlanRecord } from './custom/planTypes';
import type { ProviderErrorCategory } from './providers/providerTypes';
import { addToReferences, findReferenceLimitingModel, replaceInReferences, restoreInReferences } from './references/editReferences';
import type { SavedPanelSettings } from './savedPanelSettings';
import type { UpscaleChoice } from './upscaleChoice';

export interface ReferenceImage {
  id: string;
  name: string;
  width: number;
  height: number;
  blob: Blob;
  /** reference-editor R3: the picture the user uploaded, kept while this reference is edited; absent = pristine. */
  original?: { blob: Blob; mime: string; width: number; height: number };
}

/** The result of the reference editor (reference-editor R18). */
export interface ReferenceEdit { blob: Blob; width: number; height: number }

export type { RunStep } from './channels/runSteps';

type RunStatus ='idle' | 'running' | 'failed';
// What the panel shows for a failed run: any ProviderError fits; the flow adds the categories of the steps that are not provider calls.
export interface RunError {
  category: ProviderErrorCategory | 'validation' | 'storage-failed' | 'engine';
  retryable: boolean;
  message: string;
  details?: string;
  retryAfterMs?: number;
}
// The Generate UV run (R17): progress and the error to show. Separate from the Generate run above.
export interface UnwrapState {
  status: RunStatus;
  fraction: number; // 0-1 over the whole unwrap
  error: RunError | null;
}
export type ModelCatalog = Record<Provider, ProviderModelRecord[]>;
export interface EnhancerChoice {
  provider: Provider;
  modelId: string;
}

/** What the app tells the panel about the open project; the three flags of R18 default to false. */
interface SceneState {
  hasModel: boolean;
  hasUvs: boolean;
  readOnly?: boolean;
  setOpen?: boolean;
  setBusy?: boolean;
  normalPanelOpen?: boolean; // normal-reauthor R3: the normal map's panel is open
  albedoInForce?: AlbedoInForce | null; // normal-map R2, textures R24: the albedo image in force across the model's materials (an override picture, the model's own image, mixed or none); null: not known yet
  sourceIsSquare?: boolean | null; // normal-map R2: whether that one albedo picture is square; null when there is none
}

export type GenerateMode = 'standard' | 'custom';

/** The choices made in the panel, and what it says about them. */
export interface PanelSettingsSlice {
  prompt: string;
  references: ReferenceImage[];
  channel: GenerateChannel; // normal-map R1: the map a run makes
  normalDetail: NormalDetail; // normal-map R5: how much fine relief the normal map asks for
  provider: Provider | null;
  modelId: string | null;
  resolutionKey: ResolutionKey | null; // the output size asked of the model (R4)
  atlasKey: AtlasKey; // the size of the atlas sent in (R16); independent of the model and the output size
  atlasRender: AtlasRender; // how the atlas snapshots are drawn (R37); independent of everything else in the panel
  tileBorder: boolean; // a white border around every atlas tile (R40)
  quality: string | null;
  upscale: UpscaleChoice; // upscale R1: used by Bake
  setUpscale: (choice: UpscaleChoice) => void;
  mode: GenerateMode; // custom R1: Standard is the one-image flow, Custom the per-image plan
  customPlan: CustomPlanRecord | null; // the confirmed plan (R7); null until the first Confirm
  customSetups: NamedPlanRecord[]; // saved setups, oldest first (R6)
  replaceCurrentMasks: boolean; // mask-mode R25: Bake masks replaces the project's masks record instead of merging; written into the mask set's plan
  notice: string | null; // a plain message that is not a failure (R19: the set is saved but could not be opened)
  enhancerSnapshot: EnhancerSnapshot | null; // R41: the last enhancer call of the open project; in memory only, not part of the saved settings
  setPrompt: (prompt: string) => void;
  restoreSettings: (settings: SavedPanelSettings & { customSetups?: NamedPlanRecord[] }) => void; // the setups come from the app settings (custom-cameras R5)
  setNotice: (notice: string | null) => void;
  setEnhancerSnapshot: (snapshot: EnhancerSnapshot | null) => void;
  addReferences: (images: ReferenceImage[]) => { added: number; refused: number };
  removeReference: (id: string) => void;
  /** reference-editor R18: swaps the picture in place (same id, name and position); keeps the first original, or takes the current picture as it. Unknown id: no-op. */
  replaceReference: (id: string, edit: ReferenceEdit) => void;
  /** reference-editor R2: puts the original back and drops it. Pristine or unknown id: no-op. */
  restoreReference: (id: string) => void;
  selectModel: (provider: Provider, modelId: string) => void;
  setResolution: (key: ResolutionKey) => void;
  setAtlasKey: (key: AtlasKey) => void;
  setAtlasRender: (render: AtlasRender) => void;
  setTileBorder: (on: boolean) => void;
  setQuality: (level: string) => void;
  setMode: (mode: GenerateMode) => void;
  setChannel: (channel: GenerateChannel) => void; // normal-map R1, R2: refused when that channel is not available
  setNormalDetail: (detail: number) => void; // normal-map R5: rounded and kept inside 1..4
  setReplaceCurrentMasks: (on: boolean) => void; // mask-mode R25
  confirmCustomPlan: (plan: CustomPlanRecord) => void;
  saveCustomSetup: (name: string, plan: CustomPlanRecord) => void;
  deleteCustomSetup: (name: string) => void;
}

/** Facts about the open project, fed by app/. */
export interface SceneSlice {
  hasModel: boolean;
  hasUvs: boolean;
  readOnly: boolean; // the project is open in another tab (R18)
  setOpen: boolean; // a projection set is open (R18)
  setBusy: boolean; // a set is being entered or left (R18)
  normalPanelOpen: boolean; // normal-reauthor R3
  albedoInForce: AlbedoInForce | null; // normal-map R2, textures R24: from the app, with sourceIsSquare; null until the app has listed the materials
  sourceIsSquare: boolean | null;
  setSceneState: (scene: SceneState) => void;
}

/** The models, keys and device limit, fed by app/. */
export interface CatalogFeedSlice {
  catalog: ModelCatalog;
  hasKey: Record<Provider, boolean>;
  enhancer: EnhancerChoice | null;
  maxTextureSize: number;
  setCatalog: (catalog: ModelCatalog) => void;
  setHasKey: (provider: Provider, has: boolean) => void;
  setEnhancer: (enhancer: EnhancerChoice | null) => void;
  setMaxTextureSize: (size: number) => void;
}

/** The progress of the Generate run. */
export interface RunSlice {
  status: RunStatus;
  step: RunStep | null;
  fraction: number;
  error: RunError | null;
  failedSheets: number[]; // custom R29: the images (0-based) that failed in the last custom run
  beginRun: () => void;
  setStep: (step: RunStep, fraction: number) => void;
  failRun: (error: RunError, failedSheets?: number[]) => void; // custom R29: the indices of the images that failed, for Keep without
  clearRun: () => void;
}

/** The progress of the Generate UV run. */
export interface UnwrapSlice {
  unwrap: UnwrapState;
  beginUnwrap: () => void;
  setUnwrapProgress: (fraction: number) => void;
  failUnwrap: (error: RunError) => void;
  clearUnwrap: () => void;
}

export type GenerateState = PanelSettingsSlice & SceneSlice & CatalogFeedSlice & RunSlice & UnwrapSlice;

const clampDetail = (value: number): NormalDetail => Math.min(4, Math.max(1, Math.round(value))) as NormalDetail;

const IDLE_UNWRAP: UnwrapState = { status: 'idle', fraction: 0, error: null };
const clamp01 =(value: number): number => Math.min(1, Math.max(0, value));

export function createGenerateStore() {
  return createStore<GenerateState>()((set, get) => {
    const resettle = (patch: Partial<Pick<GenerateState, 'catalog' | 'maxTextureSize'>>): void => {
      const next = { ...get(), ...patch };
      set({ ...patch, atlasKey: settleAtlasKey(next.atlasKey, next.maxTextureSize), ...settleChosenOrDefaultModel(next.catalog, next.maxTextureSize, next) });
    };
    return {
      prompt: '',
      references: [],
      channel: 'albedo',
      normalDetail: 2,
      ...NO_SELECTION,
      atlasKey: DEFAULT_ATLAS_KEY,
      atlasRender: DEFAULT_ATLAS_RENDER,
      tileBorder: true,
      upscale: 'none',
      setUpscale: (upscale) => set({ upscale }),
      mode: 'standard',
      customPlan: null,
      customSetups: [],
      catalog: { gemini: [], openai: [], openrouter: [] },
      hasKey: { gemini: false, openai: false, openrouter: false },
      enhancer: null,
      maxTextureSize: 0,
      hasModel: false,
      hasUvs: false,
      readOnly: false,
      setOpen: false,
      setBusy: false,
      normalPanelOpen: false,
      albedoInForce: null,
      replaceCurrentMasks: false,
      sourceIsSquare: null,
      status: 'idle',
      step: null,
      fraction: 0,
      error: null,
      failedSheets: [],
      notice: null,
      enhancerSnapshot: null,
      unwrap: IDLE_UNWRAP,
      setPrompt: (prompt) => set({ prompt }),
      restoreSettings: (settings) => {
        set(settings);
        if (settings.normalDetail !== undefined) set({ normalDetail: clampDetail(settings.normalDetail) });
        set({ channel: settleChannel(get().channel, get()) });
        resettle({});
      },
      setNotice: (notice) => set({ notice }),
      setEnhancerSnapshot: (enhancerSnapshot) => set({ enhancerSnapshot }),
      addReferences: (images) => {
        const { references, added, refused } = addToReferences(get().references, images, findReferenceLimitingModel(get()));
        set({ references });
        return { added, refused };
      },
      removeReference: (id) => set({ references: get().references.filter((reference) => reference.id !== id) }),
      replaceReference: (id, edit) => {
        const { references } = get();
        const replaced = replaceInReferences(references, id, edit);
        if (replaced !== references) set({ references: replaced });
      },
      restoreReference: (id) => {
        const { references } = get();
        const restored = restoreInReferences(references, id);
        if (restored !== references) set({ references: restored });
      },
      selectModel: (provider, modelId) => {
        const { catalog, maxTextureSize } = get();
        if (findCatalogModel(catalog, provider, modelId) === null) return;
        set(settleSelection(catalog, maxTextureSize, provider, modelId, get()));
      },
      setResolution: (key) => {
        const { catalog, provider, modelId, maxTextureSize } = get();
        const info = findCatalogModel(catalog, provider, modelId);
        if (info !== null && optionsForModel(info, maxTextureSize).resolutions.some((option) => option.key === key)) set({ resolutionKey: key });
      },
      setAtlasKey: (key) => {
        if (listAtlasSizes(get().maxTextureSize).some((option) => option.key === key)) set({ atlasKey: key });
      },
      setAtlasRender: (atlasRender) => set({ atlasRender }),
      setTileBorder: (tileBorder) => set({ tileBorder }),
      setQuality: (level) => {
        const { catalog, provider, modelId, maxTextureSize } = get();
        const info = findCatalogModel(catalog, provider, modelId);
        if (info !== null && optionsForModel(info, maxTextureSize).qualityLevels.includes(level)) set({ quality: level });
      },
      setMode: (mode) => set((state) => (state.status === 'failed' ? { mode, status: 'idle', step: null, fraction: 0, error: null, failedSheets: [] } : { mode })), // a failed run belongs to the mode it ran in
      setChannel: (channel) => {
        const state = get();
        if (channel === state.channel || (channel !== 'albedo' && !isChannelAvailable(channel, state))) return;
        set(state.status === 'failed' ? { channel, status: 'idle', step: null, fraction: 0, error: null, failedSheets: [] } : { channel }); // a failed run belongs to the channel it ran in (normal-map R11)
      },
      setNormalDetail: (detail) => set({ normalDetail: clampDetail(detail) }),
      setReplaceCurrentMasks: (on) => set({ replaceCurrentMasks: on }),
      confirmCustomPlan: (customPlan) => set({ customPlan }),
      saveCustomSetup: (name, plan) => {
        const { customSetups } = get();
        const same = customSetups.findIndex((setup) => setup.name === name);
        set({ customSetups: same < 0 ? [...customSetups, { name, plan }] : customSetups.map((setup, index) => (index === same ? { name, plan } : setup)) });
      },
      deleteCustomSetup: (name) => set({ customSetups: get().customSetups.filter((setup) => setup.name !== name) }),
      setCatalog: (catalog) => resettle({ catalog }),
      setHasKey: (provider, has) => set({ hasKey: { ...get().hasKey, [provider]: has } }),
      setEnhancer: (enhancer) => set({ enhancer }),
      setMaxTextureSize: (maxTextureSize) => resettle({ maxTextureSize }),
      setSceneState: ({ hasModel, hasUvs, readOnly = false, setOpen = false, setBusy = false, normalPanelOpen = false, albedoInForce = null, sourceIsSquare = null }) =>
        set((state) => ({ hasModel, hasUvs, readOnly, setOpen, setBusy, normalPanelOpen, albedoInForce, sourceIsSquare, channel: settleChannel(state.channel, { hasModel, albedoInForce, sourceIsSquare }) })),
      beginRun: () => set({ status: 'running', step: 'capture', fraction: 0, error: null, failedSheets: [], notice: null }),
      setStep: (step, fraction) => set({ step, fraction: clamp01(fraction) }),
      failRun: (error, failedSheets = []) => set({ status: 'failed', error, failedSheets }),
      clearRun: () => set({ status: 'idle', step: null, fraction: 0, error: null, failedSheets: [] }),
      beginUnwrap: () => set({ unwrap: { status: 'running', fraction: 0, error: null } }),
      setUnwrapProgress: (fraction) => set({ unwrap: { ...get().unwrap, fraction: clamp01(fraction) } }),
      failUnwrap: (error) => set({ unwrap: { status: 'failed', fraction: 0, error } }),
      clearUnwrap: () => set({ unwrap: IDLE_UNWRAP }),
    };
  });
}

export const generateStore = createGenerateStore();

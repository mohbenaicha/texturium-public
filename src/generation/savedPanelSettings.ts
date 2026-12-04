// Generate R22: which panel fields the project saves. The one list of them.
import type { Provider } from '../keys';
import type { AtlasRender } from './atlasRender';
import type { AtlasKey } from './catalog/atlasSizes';
import type { ResolutionKey } from './catalog/modelTypes';
import type { GenerateChannel } from './channels/describeChannelAvailability';
import type { CustomPlanRecord } from './custom/planTypes';
import type { GenerateMode, ReferenceImage } from './generateStore';
import type { NormalDetail } from './normal/detailLevels';
import type { UpscaleChoice } from './upscaleChoice';

/** What the project saves of the panel (R22). */
export interface SavedPanelSettings {
  prompt: string;
  references: ReferenceImage[];
  provider: Provider | null;
  modelId: string | null;
  resolutionKey: ResolutionKey | null;
  atlasKey: AtlasKey;
  atlasRender: AtlasRender;
  tileBorder: boolean;
  quality: string | null;
  // Custom R28: left out, the panel keeps what it has (a record saved before Custom existed is read with the defaults by the reader).
  mode?: GenerateMode;
  customPlan?: CustomPlanRecord | null; // the saved setups are app-wide, not the project's (custom-cameras R7)
  // normal-map R1, R5: left out, the panel keeps what it has.
  channel?: GenerateChannel;
  normalDetail?: NormalDetail;
  upscale?: UpscaleChoice; // upscale R2
}

// Typed by every field, optional ones too: a field added above without a line here does not type-check.
export const SAVED_KEYS: Record<keyof Required<SavedPanelSettings>, true> = {
  prompt: true,
  references: true,
  provider: true,
  modelId: true,
  resolutionKey: true,
  atlasKey: true,
  atlasRender: true,
  tileBorder: true,
  quality: true,
  mode: true,
  customPlan: true,
  channel: true,
  normalDetail: true,
  upscale: true,
};

const savedKeys = Object.keys(SAVED_KEYS) as (keyof SavedPanelSettings)[];

/** The saved fields of the panel's state and nothing else of it; the values are the state's own, not copies. */
export const selectSavedSettings = (state: Required<SavedPanelSettings>): SavedPanelSettings =>
  Object.fromEntries(savedKeys.map((key) => [key, state[key]])) as unknown as SavedPanelSettings;

/** True when a saved field is another value, by identity, than before. */
export const hasSavedSettingChanged = (next: Required<SavedPanelSettings>, previous: Required<SavedPanelSettings>): boolean =>
  savedKeys.some((key) => next[key] !== previous[key]);

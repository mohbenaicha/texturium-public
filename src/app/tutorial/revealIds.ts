// What the tour asks the app to open (app/tutorial R4). The component that owns each one registers it.
export const REVEAL_TAB_MATERIALS = 'tab:materials';
export const REVEAL_TAB_UV = 'tab:uv';
export const REVEAL_TAB_PROJECTIONS = 'tab:projections';
export const REVEAL_SET_ALBEDO = 'set:albedo';
export const REVEAL_SET_MASKS = 'set:masks';
export const REVEAL_SETUP = 'setup';
export const REVEAL_NORMAL_PANEL = 'normal-panel';
export const REVEAL_NEW_PROJECT = 'new-project';
/** The capability of reading API keys from the environment (materialgen/tutorial R23). */
export const NEED_ENV_KEYS = 'env-keys';
export const REVEAL_MASK_DISPLAY = 'mask-display';
export const REVEAL_MASK_SELECT = 'mask-select';
/** Registered by the setup overlay (src/generation), which owns the id. */
export { REVEAL_SETUP_CUSTOM, REVEAL_SETUP_PLACEMENT } from '../../generation/ui/custom/useSetupDrafts';

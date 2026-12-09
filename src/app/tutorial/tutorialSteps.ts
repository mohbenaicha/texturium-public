import type { TourSection, TourStep } from '../../tutorial';
import * as show from './revealIds';

type Entry = [id: string, anchor: string, reveal?: string[]];

/** A part of the tour: its steps all run in one view ('project' is the demo ball). */
const part = (id: string, title: string, stage: string, entries: Entry[]): TourSection => ({
  id,
  title,
  steps: entries.map(([stepId, anchor, reveal]): TourStep => ({ id: stepId, anchor, stage, ...(reveal === undefined ? {} : { reveal }) })),
});

const materials = [show.REVEAL_TAB_MATERIALS];
const projections = [show.REVEAL_TAB_PROJECTIONS];
const setup = [show.REVEAL_SETUP];
const custom = [show.REVEAL_SETUP, show.REVEAL_SETUP_CUSTOM];
const placement = [...custom, show.REVEAL_SETUP_PLACEMENT];
const albedo = [show.REVEAL_SET_ALBEDO];
const masks = [show.REVEAL_SET_MASKS];
const normal = [show.REVEAL_TAB_PROJECTIONS, show.REVEAL_NORMAL_PANEL];
const settings = (section: string, anchor: string): TourSection => part(`settings-${section}`, 'Settings', `settings:${section}`, [[`settings.${section}`, anchor]]);

const envStep: TourSection = {
  id: 'settings-env',
  title: 'Settings',
  steps: [{ id: 'settings.env', anchor: 'settings-env', stage: 'settings:api-keys', needs: show.NEED_ENV_KEYS }],
};

/** The tour in the order of the spec's step table. Words are in `tutorial-text.md`, keyed by the step ids. */
export const TUTORIAL_SECTIONS: TourSection[] = [
  part('workspace', 'Workspace', 'project', [
    ['work.left', 'work-left'],
    ['work.viewport', 'work-viewport'],
    ['work.right', 'work-right'],
  ]),
  part('left', 'Left panel', 'project', [
    ['materials.shading', 'shading-mode', materials],
    ['materials.images', 'textures-tab', materials],
    ['uv.view', 'uv-tab', [show.REVEAL_TAB_UV]],
    ['projections.sets', 'saved-sets', projections],
  ]),
  part('generate', 'Generate', 'project', [
    ['generate.prompt', 'generate-prompt'],
    ['generate.references', 'generate-references'],
    ['generate.channel', 'generate-channel'],
    ['generate.model', 'generate-model'],
    ['generate.button', 'generate-button'],
    ['generate.debug', 'generate-debug'],
  ]),
  part('setup', 'Custom setup', 'project', [
    ['setup.open', 'generate-custom'],
    ['setup.tabs', 'setup-tabs', setup],
    ['setup.snapshots', 'setup-items', setup],
    ['setup.presets', 'setup-presets', setup],
    ['setup.sheets', 'setup-sheets', setup],
    ['setup.model', 'setup-settings', setup],
    ['setup.aux', 'setup-aux', setup],
    ['setup.confirm', 'setup-confirm', setup],
    ['setup.custom', 'setup-tab-custom', custom],
    ['setup.add', 'setup-add', custom],
    ['setup.view', 'camera-guide', placement],
    ['setup.take', 'camera-actions', placement],
    ['setup.keep', 'camera-actions', placement],
    ['setup.assign', 'setup-sheets', custom],
  ]),
  part('viewport', 'Viewport', 'project', [
    ['viewport.gear', 'viewport-gear'],
    ['viewport.tools', 'viewport-tools'],
    ['viewport.mesh', 'viewport-edit-mesh'],
    ['viewport.masks', 'masks-button'],
  ]),
  part('blending', 'Projection', 'project', [
    ['project.cards', 'layer-cards', albedo],
    ['project.badges', 'layer-badges', albedo],
    ['brush.mode', 'blend-mode', albedo],
    ['brush.operations', 'blend-operation', albedo],
    ['brush.sliders', 'brush-sliders', albedo],
    ['brush.drags', 'brush-sliders', albedo],
    ['blend.angle', 'max-angle', albedo],
    ['blend.switches', 'blend-switches', albedo],
    ['blend.finish', 'blend-finish', albedo],
  ]),
  part('masks', 'Material masks', 'project', [
    ['masks.set', 'layer-cards', masks],
    ['masks.opacity', 'mask-opacity', masks],
    ['masks.bake', 'blend-finish', masks],
    ['masks.display', 'mask-display', [show.REVEAL_MASK_DISPLAY]],
    ['masks.swatches', 'masks-swatches', [show.REVEAL_MASK_DISPLAY]],
    ['masks.properties', 'masks-properties', [show.REVEAL_MASK_DISPLAY, show.REVEAL_MASK_SELECT]],
  ]),
  part('normal', 'Normal map', 'project', [
    ['normal.rows', 'normal-rows', projections],
    ['normal.panel', 'normal-panel', normal],
    ['normal.sliders', 'normal-sliders', normal],
    ['normal.finish', 'normal-finish', normal],
  ]),
  part('topbar', 'Top bar', 'project', [['topbar.actions', 'topbar-actions']]),
  part('projects', 'Projects view', 'list', [
    ['projects.new', 'projects-new'],
    ['projects.import', 'projects-import'],
    ['projects.card', 'projects-card-actions'],
    ['projects.settings', 'projects-settings'],
  ]),
  settings('api-keys', 'settings-keys'),
  envStep,
  settings('models', 'settings-models'),
  settings('viewport', 'settings-viewport'),
  settings('shortcuts', 'settings-shortcuts'),
  settings('storage', 'settings-storage'),
];

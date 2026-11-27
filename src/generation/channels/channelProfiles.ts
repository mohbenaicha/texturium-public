import { NORMAL_PROGRESS_LABELS } from '../normal/detailLevels';
import type { ChannelPanelFields, GenerateChannel } from './describeChannelAvailability';
import type { RunStep } from './runSteps';

/** What the Generate panel shows for one channel. Data only: whether a run can start is AVAILABILITY_BY_CHANNEL's (generateAvailability.ts). */
export interface ChannelProfile {
  label: string;
  hint: string;
  fields: ChannelPanelFields;
  followsMode: boolean; // false: the panel's model, resolution and quality show in Custom mode too
  buttonLabel: { standard: string; custom: string }; // custom: a run that names its image count (custom R1)
  steps: readonly { step: RunStep; label: string }[]; // generate R10: the run's step list, in order
  hasAuxiliarySheet: boolean; // custom R1: the setup overlay's auxiliary card and "+ auxiliary" presets
}

// The declaration order is the order of the Channel toggle (normal-map R1).
export const CHANNEL_PROFILES: Record<GenerateChannel, ChannelProfile> = {
  albedo: {
    label: 'Albedo',
    hint: 'The base colour of the surface, without lighting.',
    fields: { prompt: true, references: true, atlas: true, customGear: true, detail: false, masks: false },
    followsMode: true,
    buttonLabel: { standard: 'Generate', custom: 'Generate (custom)' },
    steps: [
      { step: 'capture', label: 'Capturing views' },
      { step: 'enhance', label: 'Enhancing prompt' },
      { step: 'generate', label: 'Generating image' },
      { step: 'validate', label: 'Validating' },
    ],
    hasAuxiliarySheet: true,
  },
  // normal-map R4: the Normal panel hides everything a projection run needs and shows the Detail slider.
  normal: {
    label: 'Normal',
    hint: 'Surface relief that catches the light, made from the albedo picture.',
    fields: { prompt: false, references: false, atlas: false, customGear: false, detail: true, masks: false },
    followsMode: false,
    buttonLabel: { standard: 'Generate normal map', custom: 'Generate normal map' },
    // normal-map R11
    steps: [
      { step: 'prepare', label: NORMAL_PROGRESS_LABELS.prepare },
      { step: 'generate', label: NORMAL_PROGRESS_LABELS.generate },
      { step: 'derive', label: NORMAL_PROGRESS_LABELS.derive },
    ],
    hasAuxiliarySheet: true, // Normal has no Custom setup, so no overlay reads this
  },
  // mask-generation R2: the Metal-Roughness panel keeps the prompt (as the describe field), the atlas size and the Custom setup gear, and hides references.
  'metal-rough': {
    label: 'Metal-Roughness',
    hint: 'Which parts are metal and how shiny or matte each part is.',
    fields: { prompt: true, references: false, atlas: true, customGear: true, detail: false, masks: true },
    followsMode: true,
    buttonLabel: { standard: 'Generate masks', custom: 'Generate masks (custom)' },
    // mask-generation R3
    steps: [
      { step: 'capture', label: 'Capturing views' },
      { step: 'describe', label: 'Describing the materials' },
      { step: 'generate', label: 'Painting the masks' },
      { step: 'validate', label: 'Validating' },
    ],
    hasAuxiliarySheet: false, // mask-generation R17, R20
  },
};

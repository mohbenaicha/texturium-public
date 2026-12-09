// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findKnownModel } from '../../../src/generation/catalog/knownModels';
import type { GenerateChannel } from '../../../src/generation/channels/describeChannelAvailability';
import { createGenerateStore, type RunStep } from '../../../src/generation/generateStore';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { GeneratePanel } from '../../../src/generation/ui/GeneratePanel';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake/1');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

const known = (id: string) => {
  const entry = findKnownModel('gemini', id);
  if (entry === null) throw new Error(`${id} is not in the table`);
  return entry;
};
const settings = { provider: 'gemini' as const, modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K' as const, quality: null };
const RADIO: Record<GenerateChannel, string> = { albedo: 'Albedo', normal: 'Normal', 'metal-rough': 'Metal-Roughness' };

function setup(channel: GenerateChannel, mode: 'standard' | 'custom') {
  const store = createGenerateStore();
  const s = store.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: [known('gemini-nano-banana-2.1'), known('gemini-3.8-flash')], openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  s.setEnhancer({ provider: 'gemini', modelId: 'gemini-3.8-flash' });
  s.confirmCustomPlan({ sheets: [{ cameras: [0], settings }, { cameras: [1], settings }, { cameras: [2], settings }], aux: { settings } });
  s.setChannel(channel);
  s.setMode(mode);
  const props = { onGenerate: vi.fn(), onGenerateUv: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn(), onPreviewAtlas: vi.fn(async () => ({ ok: true as const, value: new Blob(['atlas']) })) };
  render(<GeneratePanel projectId="p1" store={store} logStore={createRunLogStore()} today="2026-10-19" {...props} />);
  return store;
}

const has = (role: 'button' | 'combobox' | 'slider', name: string): boolean => screen.queryByRole(role, { name }) !== null;

// What the Generate tab shows, by accessible name or text.
function shownFields() {
  const generate = screen.getByRole('tabpanel', { name: 'Generate fields' });
  return {
    prompt: screen.queryByText('Prompt') !== null,
    describe: screen.queryByText('Describe the materials (optional)') !== null,
    references: screen.queryByLabelText('Add reference images') !== null,
    selects: ['Model', 'Resolution', 'Quality'].filter((name) => has('combobox', name)),
    detail: has('slider', 'Detail'),
    additional: has('button', 'Additional settings'),
    gear: has('button', 'Custom setup'),
    exit: has('button', 'Exit custom setup'),
    button: generate.querySelector('.generate-button button')?.textContent,
  };
}

const selects = ['Model', 'Resolution', 'Quality'];
const albedo = { prompt: true, describe: false, references: true, selects, detail: false, additional: true, gear: true, exit: false, button: 'Generate' };
const normal = { prompt: false, describe: false, references: false, selects, detail: true, additional: false, gear: false, exit: false, button: 'Generate normal map' };
const metal = { prompt: false, describe: true, references: false, selects, detail: false, additional: true, gear: true, exit: false, button: 'Generate masks' };

describe('GeneratePanel fields per channel and mode (normal-map R4, mask-generation R2)', () => {
  it.each([
    ['albedo', 'standard', albedo],
    ['albedo', 'custom', { ...albedo, selects: [], exit: true, button: 'Generate (custom)' }],
    ['normal', 'standard', normal],
    ['normal', 'custom', normal],
    ['metal-rough', 'standard', metal],
    ['metal-rough', 'custom', { ...metal, selects: [], exit: true, button: 'Generate masks (custom)' }],
  ] as const)('normal-map R4, mask-generation R2: %s in %s mode', (channel, mode, expected) => {
    setup(channel, mode);
    expect(shownFields()).toEqual(expected);
  });

  it('normal-map R1: the channel options are Albedo, Normal and Metal-Roughness, in that order', () => {
    setup('albedo', 'standard');
    const options = within(screen.getByRole('radiogroup', { name: 'Channel' })).getAllByRole('radio');
    expect(options.map((option) => option.textContent)).toEqual(Object.values(RADIO));
  });
});

describe('GeneratePanel step list per channel (generate R10, normal-map R11, mask-generation R3, custom R16)', () => {
  const albedoSteps = ['Capturing views', 'Enhancing prompt', 'Generating image', 'Validating'];
  const normalSteps = ['Preparing the islands', 'Generating the height map', 'Building the normal map'];
  const maskSteps = ['Capturing views', 'Describing the materials', 'Painting the masks', 'Validating'];

  const stepLabels = (channel: GenerateChannel, mode: 'standard' | 'custom', step: RunStep, fraction: number): (string | null)[] => {
    const store = setup(channel, mode);
    act(() => {
      store.getState().beginRun();
      store.getState().setStep(step, fraction);
    });
    return within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem').map((item) => item.textContent);
  };

  it.each([
    ['albedo', albedoSteps],
    ['normal', normalSteps],
    ['metal-rough', maskSteps],
  ] as const)('generate R10, normal-map R11, mask-generation R3: the steps of %s', (channel, labels) => {
    expect(stepLabels(channel, 'standard', 'generate', 0.5)).toEqual(labels);
  });

  it('custom R16: a custom albedo run of four images (aux included) reads (2 of 4)', () => {
    expect(stepLabels('albedo', 'custom', 'generate', 0.5)[2]).toBe('Generating image (2 of 4)');
  });

  it('custom R16, mask-generation R3: a custom mask run counts its core sheets only: (2 of 3) for the same plan', () => {
    expect(stepLabels('metal-rough', 'custom', 'generate', 2 / 3)[2]).toBe('Painting the masks (2 of 3)');
  });

  it('custom R16, mask-generation R3: a custom mask run of four sheets reads (2 of 4)', () => {
    const store = setup('metal-rough', 'custom');
    act(() => {
      store.getState().confirmCustomPlan({ sheets: [0, 1, 2, 3].map((camera) => ({ cameras: [camera], settings })), aux: { settings } });
      store.getState().beginRun();
      store.getState().setStep('generate', 0.5);
    });
    expect(screen.getByText('Painting the masks (2 of 4)')).toBeTruthy();
  });
});

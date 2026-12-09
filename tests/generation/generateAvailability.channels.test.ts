import { describe, expect, it } from 'vitest';
import { findKnownModel } from '../../src/generation/catalog/knownModels';
import { describeGenerateAvailability, type GenerateAvailability } from '../../src/generation/generateAvailability';
import { createGenerateStore } from '../../src/generation/generateStore';

const known = (id: string) => {
  const entry = findKnownModel('gemini', id);
  if (entry === null) throw new Error(`${id} is not in the table`);
  return entry;
};
const settings = { provider: 'gemini' as const, modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K' as const, quality: null };

// Everything every channel needs: a model with UVs and one square albedo, a keyed image and enhancer model, and a confirmed plan of two sheets and an aux sheet.
function readyState() {
  const store = createGenerateStore();
  const s = store.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: [known('gemini-nano-banana-2.1'), known('gemini-3.8-flash')], openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  s.setEnhancer({ provider: 'gemini', modelId: 'gemini-3.8-flash' });
  s.confirmCustomPlan({ sheets: [{ cameras: [0], settings }, { cameras: [1, 2], settings }], aux: { settings } });
  return store.getState();
}

const CHANNELS = ['albedo', 'normal', 'metal-rough'] as const;
const MODES = ['standard', 'custom'] as const;

const ready: GenerateAvailability = { action: 'generate', enabled: true, reason: null };
const unwrapFirst: GenerateAvailability = { action: 'generate-uv', enabled: true, reason: null };

describe('describeGenerateAvailability per channel, mode and UVs', () => {
  it.each([
    ['albedo', 'standard', true, ready],
    ['albedo', 'standard', false, unwrapFirst],
    ['albedo', 'custom', true, { ...ready, imageCount: 3 }],
    ['albedo', 'custom', false, unwrapFirst],
    ['normal', 'standard', true, ready],
    ['normal', 'standard', false, ready],
    ['normal', 'custom', true, ready],
    ['normal', 'custom', false, ready],
    ['metal-rough', 'standard', true, ready],
    ['metal-rough', 'standard', false, ready],
    ['metal-rough', 'custom', true, { ...ready, imageCount: 2 }],
    ['metal-rough', 'custom', false, { ...ready, imageCount: 2 }],
  ] as const)('generate R6, normal-map R4, mask-generation R1: %s, %s, hasUvs %s', (channel, mode, hasUvs, expected) => {
    // toStrictEqual: an imageCount that should be absent must not be there at all.
    expect(describeGenerateAvailability({ ...readyState(), channel, mode, hasUvs })).toStrictEqual(expected);
  });

  it.each(CHANNELS)('generate R6: a read-only scene without UVs gives action generate-uv on %s', (channel) => {
    expect(describeGenerateAvailability({ ...readyState(), channel, readOnly: true, hasUvs: false })).toStrictEqual({ action: 'generate-uv', enabled: false, reason: 'This project is open in another tab.' });
  });
});

describe('describeGenerateAvailability gate order on every channel (generate R6, normal-reauthor R3)', () => {
  const allClosed = { hasModel: false, readOnly: true, setOpen: true, normalPanelOpen: true, setBusy: true, unwrap: { status: 'running' as const, step: null, fraction: 0, error: null } };
  // Each row opens the gates before it, so the next one is the first that fails.
  const gates = [
    { open: {}, reason: 'Load a 3D model first.' },
    { open: { hasModel: true }, reason: 'This project is open in another tab.' },
    { open: { readOnly: false }, reason: 'Exit projection mode first.' },
    { open: { setOpen: false }, reason: 'Close the normal panel first.' },
    { open: { normalPanelOpen: false }, reason: 'Wait for the current task to finish.' },
    { open: { setBusy: false }, reason: 'UVs are being generated.' },
  ];
  const cases = CHANNELS.flatMap((channel) => MODES.map((mode) => [channel, mode] as const));

  it.each(cases)('generate R6, normal-reauthor R3: %s, %s: the first failing check wins', (channel, mode) => {
    const base = readyState();
    let closed = { ...allClosed };
    for (const [index, gate] of gates.entries()) {
      closed = { ...closed, ...gate.open };
      for (const hasUvs of [true, false]) {
        const action = index === 0 || hasUvs ? 'generate' : 'generate-uv';
        const input = { ...base, ...closed, channel, mode, hasUvs };
        expect(describeGenerateAvailability(input)).toStrictEqual({ action, enabled: false, reason: gate.reason });
      }
    }
  });
});

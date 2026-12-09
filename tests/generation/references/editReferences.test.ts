import { describe, expect, it } from 'vitest';
import type { ProviderModelRecord } from '../../../src/generation/catalog/modelTypes';
import type { ReferenceImage } from '../../../src/generation/generateStore';
import { addToReferences, findReferenceLimitingModel, replaceInReferences, restoreInReferences } from '../../../src/generation/references/editReferences';

const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 64, height: 64, blob: new Blob(['x'], { type: 'image/png' }) });
const EDIT = { blob: new Blob(['y'], { type: 'image/png' }), width: 32, height: 32 };
const model = (id: string, maxReferenceImages: number): ProviderModelRecord => ({ provider: 'openai', id, role: 'image', displayName: id, verified: true, resolutions: [], qualityLevels: [], maxReferenceImages });

describe('editReferences (generate R4, custom R13, reference-editor R2, R18)', () => {
  it('generate R4 appends what the model has room for and counts the rest as refused, leaving the given list alone', () => {
    const list = [image('a')];
    const result = addToReferences(list, [image('a'), image('b'), image('b'), image('c')], model('m', 3));
    expect(result).toMatchObject({ added: 1, refused: 1 });
    expect(result.references.map((reference) => reference.id)).toEqual(['a', 'b']);
    expect(list).toHaveLength(1);
  });

  it('custom R13 the limiting model is the lead sheet\'s in Custom and the panel\'s otherwise', () => {
    const panel = model('panel', 16);
    const lead = model('lead', 3);
    const input = {
      catalog: { gemini: [], openai: [panel, lead], openrouter: [] },
      provider: 'openai' as const,
      modelId: 'panel',
      customPlan: { sheets: [{ cameras: [0], settings: { provider: 'openai' as const, modelId: 'lead', resolutionKey: '1K' as const, quality: null } }], aux: null },
    };
    expect(findReferenceLimitingModel({ ...input, mode: 'custom' })).toBe(lead);
    expect(findReferenceLimitingModel({ ...input, mode: 'standard' })).toBe(panel);
    expect(findReferenceLimitingModel({ ...input, mode: 'custom', customPlan: null })).toBe(panel);
  });

  it('reference-editor R18 replace of an unknown id gives back the given list', () => {
    const list = [image('a')];
    expect(replaceInReferences(list, 'nobody', EDIT)).toBe(list);
    expect(replaceInReferences(list, 'a', EDIT)[0]).toMatchObject({ id: 'a', width: 32, original: { width: 64 } });
  });

  it('reference-editor R2 restore of a pristine or unknown id gives back the given list, else the original', () => {
    const list = [image('a')];
    expect(restoreInReferences(list, 'a')).toBe(list);
    expect(restoreInReferences(list, 'nobody')).toBe(list);
    const restored = restoreInReferences(replaceInReferences(list, 'a', EDIT), 'a');
    expect(restored).toEqual(list);
    expect('original' in restored[0]!).toBe(false);
  });
});

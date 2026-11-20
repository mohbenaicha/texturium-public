import { describe, expect, it } from 'vitest';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { CustomPlanRecord, SheetSettings } from '../../../src/generation';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { buildCustomGenerateInputs, createSheetModels } from '../../../src/app/generate/buildCustomGenerateInputs';

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: SUNBURST }, { cameras: [1, 2], settings: SUNBURST }], aux: { settings: SUNBURST } };
const SIZES = { enhancerImageMaxPx: 1024, referenceImageMaxPx: null };

function readyState(maxTextureSize = 8192) {
  const store = createGenerateStore();
  const s = store.getState();
  s.setMaxTextureSize(maxTextureSize);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] });
  s.setHasKey('openai', true);
  s.setHasKey('gemini', true);
  s.selectModel('openai', 'gpt-image-2.5-sunburst');
  return store;
}

describe('createSheetModels (custom R12)', () => {
  it('custom R12 lists the canvases the sheet\'s model returns at its resolution, and none for a model it does not know', () => {
    const { catalog, maxTextureSize } = readyState().getState();
    const models = createSheetModels(catalog, maxTextureSize);
    const canvases = models.listCanvases(SUNBURST);
    expect(canvases.length).toBeGreaterThan(0);
    for (const { width, height } of canvases) expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
    expect(models.listCanvases({ ...SUNBURST, modelId: 'gone' })).toEqual([]);
  });

  it('custom R12 sizeOf is the square side of the resolution key, 0 for an unknown key or model', () => {
    const { catalog, maxTextureSize } = readyState().getState();
    const models = createSheetModels(catalog, maxTextureSize);
    expect(models.sizeOf(SUNBURST)).toBe(1024);
    expect(models.sizeOf({ ...SUNBURST, modelId: 'gone' })).toBe(0);
  });
});

describe('buildCustomGenerateInputs (custom R13)', () => {
  it('custom R13 takes the plan, prompt, references and settings from the panel and the sizes from the app settings', () => {
    const store = readyState();
    store.getState().setPrompt('weathered bronze');
    store.getState().setAtlasRender('wireframe');
    store.getState().setTileBorder(false);
    store.getState().confirmCustomPlan(PLAN);
    const inputs = buildCustomGenerateInputs('p1', store.getState(), SIZES);
    expect(inputs).toMatchObject({ projectId: 'p1', prompt: 'weathered bronze', channel: 'albedo', plan: PLAN, atlasRender: 'wireframe', tileBorder: false, references: [], ...SIZES });
    expect(inputs?.enhancer).toEqual({ provider: 'openai', modelId: expect.any(String) });
  });

  it('custom R13 is null with no plan or no enhancer', () => {
    const store = readyState();
    expect(buildCustomGenerateInputs('p1', store.getState(), SIZES)).toBeNull();
    store.getState().confirmCustomPlan(PLAN);
    store.getState().setCatalog({ gemini: [], openai: KNOWN_MODELS.filter((model) => model.provider === 'openai' && model.role === 'image'), openrouter: [] });
    expect(buildCustomGenerateInputs('p1', store.getState(), SIZES)).toBeNull();
  });

  it('custom R29 Keep without needs no enhancer and no panel plan: it runs on the plan the failed run used', () => {
    const store = readyState();
    store.getState().setCatalog({ gemini: [], openai: KNOWN_MODELS.filter((model) => model.provider === 'openai' && model.role === 'image'), openrouter: [] });
    const used = { plan: PLAN, prompt: 'p', channel: 'albedo' as const, atlasRender: 'grey' as const, tileBorder: true, references: [], enhancerImageMaxPx: 1024, referenceImageMaxPx: null };
    const checkpoint = { sheets: [], enhancedPrompt: 'text', used };
    const inputs = buildCustomGenerateInputs('p1', store.getState(), SIZES, checkpoint, true);
    expect(inputs).toMatchObject({ plan: PLAN, enhancer: null, enhancerLevel: null, keepWithout: true });
    expect(buildCustomGenerateInputs('p1', store.getState(), SIZES, checkpoint)).toBeNull(); // Retry still needs an enhancer
  });

  it('custom R18 passes the checkpoint to resume and Keep without as asked', () => {
    const store = readyState();
    store.getState().confirmCustomPlan(PLAN);
    const checkpoint = { sheets: [], enhancedPrompt: 'text' };
    const inputs = buildCustomGenerateInputs('p1', store.getState(), SIZES, checkpoint, true);
    expect(inputs?.resume).toBe(checkpoint);
    expect(inputs?.keepWithout).toBe(true);
    expect(buildCustomGenerateInputs('p1', store.getState(), SIZES)).not.toHaveProperty('resume');
  });
});

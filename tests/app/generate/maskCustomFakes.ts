import type { CustomPlanRecord } from '../../../src/generation';
import type { MaskCustomDeps, MaskCustomInputs } from '../../../src/app/generate/runMaskCustomGenerate';
import { makeRun, type RunOptions } from './customRunFakes';
import { MATERIALS, maskHarness } from './maskRunFakes';

// The custom run's fakes (named sheets, fake models) with the mask run's extras: the describe model, the albedo picture, the masks package, matching.
export function makeMaskCustomRun(options: RunOptions = {}) {
  const custom = makeRun(options);
  const mask = maskHarness();
  const labelled: number[] = [];
  const components: string[][] = [];
  const deps = {
    ...custom.deps,
    engine: { ...custom.deps.engine, captureLabelledSheet: mask.raw.engine.captureLabelledSheet },
    createPromptEnhancer: mask.raw.createPromptEnhancer,
    store: { ...custom.deps.store, loadProject: mask.raw.store.loadProject, readBlob: mask.raw.store.readBlob, saveMaskMatches: mask.raw.store.saveMaskMatches },
    ensureMasksPackage: mask.raw.ensureMasksPackage,
    matching: mask.raw.matching,
    onLabelledSheet: (png: Blob) => labelled.push(png.size),
    onComponents: (list: ReadonlyArray<{ name: string }>) => components.push(list.map((component) => component.name)),
  } as unknown as MaskCustomDeps;

  const inputs = (plan: CustomPlanRecord, over: Partial<MaskCustomInputs> = {}): MaskCustomInputs => ({
    projectId: 'p1',
    prompt: 'a worn chest',
    plan,
    describe: { provider: 'openai', modelId: 'gpt-6-luna' },
    describeLevel: 'none',
    enhancerImageMaxPx: 1024,
    materials: MATERIALS,
    ...over,
  });
  return { deps, calls: custom.calls, inputs, session: custom.session, mask, labelled, components };
}

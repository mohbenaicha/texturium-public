import { describe, expect, it, vi } from 'vitest';
import { runMaskGenerate } from '../../../src/app/generate/runMaskGenerate';
import { buildMaskDescribeText } from '../../../src/generation/masks/maskPrompts';
import { ALBEDO, callsOf, inputs, maskHarness, MATERIALS, providerError } from './maskRunFakes';

const ROW = { id: 'row-wood', name: 'Wood', description: 'oak planks', material: 'Oak Wood' };

/** A project that already holds masks: one row, "Wood" (the fake describe reply names Wood and Steel). */
const projectWith = (masks: unknown) => ({
  pictures: [ALBEDO],
  slots: MATERIALS.map((material) => ({ ...material, channel: 'albedo' as const, pictureId: ALBEDO.id })),
  ...(masks === undefined ? {} : { masks }),
});
const masksOf = (row = ROW) => ({ componentIds: [row.id], core: { rows: [{ label: 0, name: row.name, description: row.description, location: '', defaultMaterial: row.material }] } });
const storeWith = (project: unknown) => ({ loadProject: vi.fn(async () => ({ ok: true, value: project })) }) as never;
const keptIds = (h: ReturnType<typeof maskHarness>): string[] => (callsOf(h.raw.store.saveSet)[0]![1] as { maskPlan: { components: { id: string }[] } }).maskPlan.components.map((component) => component.id);

describe('runMaskGenerate: existing materials (mask-generation R24)', () => {
  it('mask-generation R24 a project with masks sends the existing-materials block in the one describe call', async () => {
    const h = maskHarness({ store: storeWith(projectWith(masksOf())) });
    await runMaskGenerate(inputs({ prompt: 'a worn chest' }), h.deps);
    expect(h.describeCalls).toHaveLength(1);
    expect(h.describeCalls[0]!.request.prompt).toBe(buildMaskDescribeText('a worn chest', [ROW]));
  });

  it('mask-generation R24 a component named like a row keeps that row id in the saved plan, a new name gets a fresh one', async () => {
    const h = maskHarness({ store: storeWith(projectWith(masksOf())) });
    await runMaskGenerate(inputs(), h.deps);
    const ids = keptIds(h);
    expect(ids[0]).toBe('row-wood');
    expect(ids[1]).not.toBe('row-wood');
    expect(ids[1]!.length).toBeGreaterThan(0);
  });

  it('mask-generation R24 with no masks the describe text is R7 byte for byte and every id is fresh', async () => {
    const h = maskHarness({ store: storeWith(projectWith(undefined)) });
    await runMaskGenerate(inputs({ prompt: 'a worn chest' }), h.deps);
    expect(h.describeCalls[0]!.request.prompt).toBe(buildMaskDescribeText('a worn chest'));
    expect(keptIds(h)).not.toContain('row-wood');
  });

  it('mask-generation R24 with Replace current masks on nothing is reused and no block is sent', async () => {
    const h = maskHarness({ store: storeWith(projectWith(masksOf())) });
    await runMaskGenerate(inputs({ prompt: 'a worn chest', replaceCurrent: true }), h.deps);
    expect(h.describeCalls[0]!.request.prompt).toBe(buildMaskDescribeText('a worn chest'));
    expect(keptIds(h)).not.toContain('row-wood');
  });

  it('mask-generation R24 a project that cannot be read for the block never fails the run', async () => {
    let calls = 0;
    const loadProject = vi.fn(async () => {
      calls += 1;
      return calls === 1 ? { ok: true, value: projectWith(masksOf()) } : { ok: false, error: { code: 'unavailable', message: 'x' } };
    });
    const h = maskHarness({ store: { loadProject } as never });
    const outcome = await runMaskGenerate(inputs({ prompt: 'a worn chest' }), h.deps);
    expect(outcome.ok).toBe(true);
    expect(h.describeCalls[0]!.request.prompt).toBe(buildMaskDescribeText('a worn chest'));
  });

  it('mask-generation R11, R24 Retry keeps the ids chosen after describe, even if the rows changed meanwhile', async () => {
    const first = maskHarness({ store: storeWith(projectWith(masksOf())), image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runMaskGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('the image call should have failed');
    expect(failed.checkpoint.componentIds?.[0]).toBe('row-wood');
    const second = maskHarness({ store: storeWith(projectWith(undefined)) });
    await runMaskGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(second.describeCalls).toHaveLength(0);
    expect(keptIds(second)).toEqual(failed.checkpoint.componentIds);
  });
});

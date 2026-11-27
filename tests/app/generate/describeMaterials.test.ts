// Mask-generation R24: where the component ids of a run come from. Reuse by name and keeping them over a Retry, on the saved record, are pinned in
// runMaskGenerate.existing.test.ts; this pins that fresh ids do not draw on the run's own id maker, which names the set.
import { describe, expect, it } from 'vitest';
import { runMaskGenerate } from '../../../src/app/generate/runMaskGenerate';
import { callsOf, inputs, maskHarness } from './maskRunFakes';

type SavedPlan = { id: string; maskPlan: { components: { id: string }[] } };
const savedSet = (h: ReturnType<typeof maskHarness>): SavedPlan => callsOf(h.raw.store.saveSet)[0]![1] as SavedPlan;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('the component ids of a mask run (mask-generation R24)', () => {
  it('mask-generation R24 fresh component ids are UUIDs, and the run asks its id maker once, for the set', async () => {
    const h = maskHarness();
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    expect(h.raw.newId).toHaveBeenCalledTimes(1);
    expect(savedSet(h).id).toBe('set-1');
    const ids = savedSet(h).maskPlan.components.map((component) => component.id);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

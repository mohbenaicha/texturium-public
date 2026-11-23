import { describe, expect, it, vi } from 'vitest';
import { paletteFor, parseBaseMaterials, type BaseMaterialTable } from '../../../src/materialMasks';
import { buildRowsFromPlan, resolvePlanMatches } from '../../../src/app/masks/buildRowsFromPlan';
import type { MaskPlan } from '../../../src/projects/records/maskPlanRecord';

const TABLE: BaseMaterialTable = parseBaseMaterials({ Steel: [0.3, 1, [100, 100, 100]], Wood: [0.7, 0, [120, 80, 40]] });

const plan = (overrides: Partial<MaskPlan> = {}): MaskPlan => ({
  albedoPictureId: 'pic-1',
  describeModelId: 'm',
  userPrompt: '',
  components: [{ id: 'c-body', name: 'Body', description: 'the steel body', location: 'centre' }, { id: 'c-handle', name: 'Handle', description: 'wooden handle', location: 'top' }],
  palette: paletteFor(2),
  ...overrides,
});

describe('buildRowsFromPlan (mask-mode R12)', () => {
  it('mask-mode R12 makes one row per component with its name, description, location and the matched material\'s roughness and metal; no height; mix off', () => {
    const rows = buildRowsFromPlan(plan(), [{ material: 'Steel', top3: ['Steel', 'Wood', 'Generic'], kind: 'embedding' }, { material: 'Wood', top3: ['Wood'], kind: 'keyword' }], TABLE);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ label: 0, name: 'Body', description: 'the steel body', location: 'centre', material: 'Steel', rough: 0.3, metal: 1, height: 0, matchKind: 'embedding' });
    expect(rows[1]).toMatchObject({ label: 1, name: 'Handle', material: 'Wood', rough: 0.7, metal: 0 });
    expect(rows.every((row) => row.mix === undefined || !row.mix.on)).toBe(true);
  });

  it('mask-mode R12 without matches every row starts at Generic', () => {
    const rows = buildRowsFromPlan(plan(), undefined, TABLE);
    expect(rows.map((row) => row.material)).toEqual(['Generic', 'Generic']);
  });
});

describe('resolvePlanMatches (mask-mode R12, mask-generation R12)', () => {
  it('mask-mode R12 the plan\'s own matches are used as they are, and nothing is computed', async () => {
    const matches = [{ material: 'Steel', top3: [], kind: 'embedding' as const }, { material: 'Wood', top3: [], kind: 'embedding' as const }];
    const match = vi.fn();
    expect(await resolvePlanMatches(plan({ matches }), match)).toBe(matches);
    expect(match).not.toHaveBeenCalled();
  });

  it('mask-mode R12 matching that is not finished is computed now', async () => {
    const computed = [{ material: 'Steel', top3: [], kind: 'keyword' as const }, { material: 'Wood', top3: [], kind: 'keyword' as const }];
    const match = vi.fn(async () => computed);
    expect(await resolvePlanMatches(plan(), match)).toBe(computed);
    expect(match).toHaveBeenCalledWith(plan().components);
  });

  it('mask-mode R12 matching that cannot be made leaves the rows at Generic', async () => {
    expect(await resolvePlanMatches(plan(), async () => null)).toBeUndefined();
  });
});

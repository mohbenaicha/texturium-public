import { describe, expect, it } from 'vitest';
import { readCustomPlan, readCustomSetups } from '../../../src/projects/records/customPlanRecords';
import { FieldProblem } from '../../../src/projects/records/fieldReaders';

const settings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const plan = { sheets: [{ cameras: [0], settings }, { cameras: [1, 3], settings: { ...settings, quality: null } }], aux: { settings } };
const refused = (read: () => unknown): string => {
  try {
    read();
  } catch (error) {
    if (error instanceof FieldProblem) return error.fieldPath;
  }
  return 'accepted';
};

describe('readCustomPlan (custom R28)', () => {
  it('custom R28 a stored plan reads back equal, with a null quality kept', () => {
    expect(readCustomPlan(plan, 'plan')).toEqual(plan);
  });

  it('custom R28 a plan without an aux sheet reads as null aux; unknown fields are dropped', () => {
    const read = readCustomPlan({ sheets: [{ cameras: [2], settings, extra: 1 }], aux: null, more: 2 }, 'plan');
    expect(read).toEqual({ sheets: [{ cameras: [2], settings }], aux: null });
  });

  it('custom R28 a plan that names a model the catalog no longer lists is still read', () => {
    const gone = { ...plan, sheets: [{ cameras: [0], settings: { ...settings, modelId: 'no-longer-listed' } }] };
    expect(readCustomPlan(gone, 'plan').sheets[0]!.settings.modelId).toBe('no-longer-listed');
  });

  it('custom R3 a camera in two sheets, a camera outside 0-5 and more than 6 sheets are refused', () => {
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings }, { cameras: [0], settings }], aux: null }, 'plan'))).toBe('plan.sheets[1].cameras[0]');
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [6], settings }], aux: null }, 'plan'))).toBe('plan.sheets[0].cameras[0]');
    expect(refused(() => readCustomPlan({ sheets: Array.from({ length: 7 }, () => ({ cameras: [], settings })), aux: null }, 'plan'))).toBe('plan.sheets');
  });

  it('custom R28 a wrong provider, resolution or quality type is refused with its path', () => {
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings: { ...settings, provider: 'x' } }], aux: null }, 'plan'))).toBe('plan.sheets[0].settings.provider');
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings: { ...settings, resolutionKey: '8K' } }], aux: null }, 'plan'))).toBe('plan.sheets[0].settings.resolutionKey');
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings: { ...settings, quality: 5 } }], aux: null }, 'plan'))).toBe('plan.sheets[0].settings.quality');
    expect(refused(() => readCustomPlan({ sheets: [], aux: undefined }, 'plan'))).toBe('plan.aux');
  });
});

describe('readCustomSetups (custom R6, R28)', () => {
  it('custom R6 saved setups read back in order', () => {
    const setups = [{ name: 'Mine', plan }, { name: 'Other', plan: { sheets: [{ cameras: [0, 1, 2, 3, 4, 5], settings }], aux: null } }];
    expect(readCustomSetups(setups, 'setups')).toEqual(setups);
  });

  it('custom R6 a setup without a name is refused', () => {
    expect(refused(() => readCustomSetups([{ name: '', plan }], 'setups'))).toBe('setups[0].name');
  });

  it('custom R6 a name used twice keeps the later setup only', () => {
    const other = { sheets: [{ cameras: [4], settings }], aux: null };
    expect(readCustomSetups([{ name: 'A', plan }, { name: 'A', plan: other }], 'setups')).toEqual([{ name: 'A', plan: other }]);
  });
});

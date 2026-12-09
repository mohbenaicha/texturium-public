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

  it('generate R53 a stored plan sheet accepts the 8K output size', () => {
    const eightK = { sheets: [{ cameras: [0], settings: { ...settings, resolutionKey: '8K' } }], aux: null };
    expect(readCustomPlan(eightK, 'plan')).toEqual(eightK);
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
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings: { ...settings, resolutionKey: '3K' } }], aux: null }, 'plan'))).toBe('plan.sheets[0].settings.resolutionKey');
    expect(refused(() => readCustomPlan({ sheets: [{ cameras: [0], settings: { ...settings, quality: 5 } }], aux: null }, 'plan'))).toBe('plan.sheets[0].settings.quality');
    expect(refused(() => readCustomPlan({ sheets: [], aux: undefined }, 'plan'))).toBe('plan.aux');
  });
});

const userCamera = { azimuthDeg: 30, elevationDeg: -10, halfInRadii: 0.8, rightInRadii: 0.1, upInRadii: -0.2 };
const framed = (userCameras: unknown, cameras: number[] = [0]) => ({ sheets: [{ cameras, settings }], aux: null, userCameras });

describe('readCustomPlan with user cameras (custom-cameras)', () => {
  it('custom-cameras R1 a plan with one to six user cameras reads back equal', () => {
    expect(readCustomPlan(framed([userCamera]), 'plan')).toEqual(framed([userCamera]));
    const six = framed(Array.from({ length: 6 }, () => userCamera), [5]);
    expect(readCustomPlan(six, 'plan')).toEqual(six);
  });

  it('custom-cameras R1 a camera index must be below the length of the user camera list', () => {
    expect(refused(() => readCustomPlan(framed([userCamera], [1]), 'plan'))).toBe('plan.sheets[0].cameras[0]');
    expect(readCustomPlan(framed([userCamera, userCamera], [1]), 'plan').sheets[0]!.cameras).toEqual([1]);
  });

  it('custom-cameras R2 an empty list, seven entries and a value that is not a list are refused', () => {
    for (const list of [[], Array.from({ length: 7 }, () => userCamera), 'x', null]) {
      expect(refused(() => readCustomPlan(framed(list, []), 'plan')), JSON.stringify(list)).toBe('plan.userCameras');
    }
  });

  it('custom-cameras R2 each of the five numbers must be finite, elevation within -90..90 and the half above 0', () => {
    const bad: [string, unknown][] = [
      ['azimuthDeg', '30'],
      ['azimuthDeg', Number.POSITIVE_INFINITY],
      ['elevationDeg', 90.1],
      ['elevationDeg', -90.1],
      ['halfInRadii', 0],
      ['halfInRadii', -1],
      ['rightInRadii', Number.NaN],
      ['upInRadii', undefined],
    ];
    for (const [field, value] of bad) {
      const read = () => readCustomPlan(framed([{ ...userCamera, [field]: value }]), 'plan');
      expect(refused(read), `${field}=${String(value)}`).toBe(`plan.userCameras[0].${field}`);
    }
    for (const elevationDeg of [-90, 90]) expect(readCustomPlan(framed([{ ...userCamera, elevationDeg }]), 'plan').userCameras![0]!.elevationDeg).toBe(elevationDeg);
  });

  it('custom-cameras R2 fields a user camera does not know are dropped', () => {
    expect(readCustomPlan(framed([{ ...userCamera, extra: 1 }]), 'plan')).toEqual(framed([userCamera]));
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

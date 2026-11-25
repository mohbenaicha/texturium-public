import { describe, expect, it } from 'vitest';
import { decideRowEnter, type EnterContext } from '../../../src/app/normal/decideRowEnter';

const OPEN: EnterContext = { modelLoaded: true, projectReadOnly: false, projectionOpen: false, panelOpen: false, generationRunning: false, modelHasUvs: true, pictureSide: 1024, pictureFilePresent: true, baseFile: 'no-recipe' };

// The R2 table, as data: the order is the spec's order; every entry says when it applies.
const TABLE: { reason: string; applies: (context: EnterContext) => boolean }[] = [
  { reason: 'Load a model first.', applies: (c) => !c.modelLoaded },
  { reason: 'This project is open in another tab.', applies: (c) => c.projectReadOnly },
  { reason: 'Exit the projection first.', applies: (c) => c.projectionOpen },
  { reason: 'Close the normal panel first.', applies: (c) => c.panelOpen },
  { reason: 'Wait for the current task to finish.', applies: (c) => c.generationRunning },
  { reason: 'This model has no UV layout.', applies: (c) => !c.modelHasUvs },
  { reason: 'This normal map is too large to edit.', applies: (c) => c.pictureSide > 2048 },
  { reason: 'The normal map file is missing.', applies: (c) => !c.pictureFilePresent || c.baseFile === 'missing' },
];

describe('decideRowEnter', () => {
  it('normal-reauthor R2 when no row holds, Enter is enabled', () => {
    expect(decideRowEnter(OPEN)).toEqual({ enabled: true });
    expect(decideRowEnter({ ...OPEN, baseFile: 'present' })).toEqual({ enabled: true });
  });

  it.each([
    ['row 1', { modelLoaded: false }, 'Load a model first.'],
    ['row 2', { projectReadOnly: true }, 'This project is open in another tab.'],
    ['row 3', { projectionOpen: true }, 'Exit the projection first.'],
    ['row 4', { panelOpen: true }, 'Close the normal panel first.'],
    ['row 5', { generationRunning: true }, 'Wait for the current task to finish.'],
    ['row 6', { modelHasUvs: false }, 'This model has no UV layout.'],
    ['row 7', { pictureSide: 2049 }, 'This normal map is too large to edit.'],
    ['row 8 (picture file)', { pictureFilePresent: false }, 'The normal map file is missing.'],
    ['row 8 (base file)', { baseFile: 'missing' }, 'The normal map file is missing.'],
  ] as const)('normal-reauthor R2 %s alone disables Enter with its reason', (_row, patch, reason) => {
    expect(decideRowEnter({ ...OPEN, ...patch })).toEqual({ enabled: false, reason });
  });

  it('normal-reauthor R2 the picture side 2048 is allowed and 2049 is not (boundary)', () => {
    expect(decideRowEnter({ ...OPEN, pictureSide: 2048 })).toEqual({ enabled: true });
    expect(decideRowEnter({ ...OPEN, pictureSide: 2049 }).enabled).toBe(false);
    expect(decideRowEnter({ ...OPEN, pictureSide: 1 })).toEqual({ enabled: true });
  });

  it('normal-reauthor R2 the first row that holds wins, for every combination of the conditions (exhaustive)', () => {
    const flags = ['modelLoaded', 'projectReadOnly', 'projectionOpen', 'panelOpen', 'generationRunning', 'modelHasUvs', 'tooLarge', 'pictureFilePresent', 'baseMissing'] as const;
    for (let mask = 0; mask < 1 << flags.length; mask += 1) {
      const on = (index: number): boolean => (mask & (1 << index)) !== 0;
      const context: EnterContext = {
        modelLoaded: on(0), projectReadOnly: on(1), projectionOpen: on(2), panelOpen: on(3), generationRunning: on(4), modelHasUvs: on(5),
        pictureSide: on(6) ? 4096 : 1024, pictureFilePresent: on(7), baseFile: on(8) ? 'missing' : 'present',
      };
      const expected = TABLE.find((row) => row.applies(context));
      expect(decideRowEnter(context), `mask ${mask}`).toEqual(expected === undefined ? { enabled: true } : { enabled: false, reason: expected.reason });
    }
  });

  it('normal-reauthor R2 a row that holds hides the ones after it: a missing file is not reported while a task is running', () => {
    expect(decideRowEnter({ ...OPEN, generationRunning: true, pictureFilePresent: false })).toEqual({ enabled: false, reason: 'Wait for the current task to finish.' });
  });
});

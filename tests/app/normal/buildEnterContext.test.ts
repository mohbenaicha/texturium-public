import { describe, expect, it } from 'vitest';
import { buildEnterContext, type EnterScene } from '../../../src/app/normal/buildEnterContext';
import { decideRowEnter } from '../../../src/app/normal/decideRowEnter';
import type { NormalRecipeRecord } from '../../../src/projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';

const picture = (id: string, side = 1024): PictureRecord => ({
  id,
  channel: 'normal',
  blobKey: `pictures/${id}.png`,
  width: side,
  height: side,
  createdAt: '2026-11-24T10:00:00.000Z',
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'm' },
});
const recipe = (pictureId: string): NormalRecipeRecord => ({ pictureId, baseBlobKey: `normals/${pictureId}.png`, baseKind: 'normal', params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 }, createdAt: '2026-11-24T10:00:00.000Z' });

const scene = (over: Partial<EnterScene> = {}): EnterScene => ({
  modelLoaded: true,
  canWrite: true,
  projectionOpen: false,
  panelOpen: false,
  taskRunning: false,
  uvSource: 'file',
  pictures: [picture('n1')],
  recipes: [],
  ...over,
});

describe('buildEnterContext (normal-reauthor R2)', () => {
  it('normal-reauthor R2 a loaded writable project with UVs and a picture is enterable', () => {
    expect(decideRowEnter(buildEnterContext(scene(), 'n1'))).toEqual({ enabled: true });
  });

  it.each([
    ['no model', { modelLoaded: false }, 'Load a model first.'],
    ['read-only', { canWrite: false }, 'This project is open in another tab.'],
    ['a set open', { projectionOpen: true }, 'Exit the projection first.'],
    ['the panel open', { panelOpen: true }, 'Close the normal panel first.'],
    ['a task running', { taskRunning: true }, 'Wait for the current task to finish.'],
    ['no UVs', { uvSource: 'none' as const }, 'This model has no UV layout.'],
    ['a large picture', { pictures: [picture('n1', 4096)] }, 'This normal map is too large to edit.'],
  ])('normal-reauthor R2 %s refuses with its reason', (_name, over, reason) => {
    expect(decideRowEnter(buildEnterContext(scene(over), 'n1'))).toEqual({ enabled: false, reason });
  });

  it('normal-reauthor R2 the larger of width and height decides the size', () => {
    const wide = { ...picture('n1'), width: 4096, height: 512 };
    expect(buildEnterContext(scene({ pictures: [wide] }), 'n1').pictureSide).toBe(4096);
  });

  it('normal-reauthor R2 a picture with a recipe has its base file present, one without has none; both files are the record\'s listing', () => {
    expect(buildEnterContext(scene({ recipes: [recipe('n1')] }), 'n1')).toMatchObject({ baseFile: 'present', pictureFilePresent: true });
    expect(buildEnterContext(scene(), 'n1')).toMatchObject({ baseFile: 'no-recipe', pictureFilePresent: true });
  });

  it('normal-reauthor R2 a picture the record does not hold has no file', () => {
    expect(decideRowEnter(buildEnterContext(scene(), 'gone'))).toEqual({ enabled: false, reason: 'The normal map file is missing.' });
  });
});

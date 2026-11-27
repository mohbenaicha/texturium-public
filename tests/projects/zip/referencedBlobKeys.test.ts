// P4-S1: the order of the files a project points to, which is the order of the zip entries.
import { describe, expect, it } from 'vitest';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';

const reference = (blobKey: string, originalBlobKey?: string) => ({ blobKey, originalBlobKey });
const setWith = (...blobKeys: string[]) => ({ images: blobKeys.map((blobKey) => ({ blobKey })) }) as unknown as SavedSetRecord;

// Only the fields that name files are given.
const project = {
  modelBlobKey: 'model-edit-1.glb',
  originalModelBlobKey: 'model.glb',
  pictures: [{ blobKey: 'pictures/b.png' }, { blobKey: 'pictures/a.png' }],
  masks: { labelsBlobKey: 'masks/m.png' },
  normalRecipes: [{ baseBlobKey: 'normals/z.png' }, { baseBlobKey: 'normals/y.png' }],
  generate: { referenceImages: [reference('references/r2', 'reference-originals/r2'), reference('references/r1')] },
} as unknown as ProjectRecord;

describe('the order of the files a project points to', () => {
  it('projects R13 model, original, pictures, mask labels, bases, references (picture then original), set images, each in record order', () => {
    expect(referencedBlobKeys(project, [setWith('sets/z/images/1', 'sets/z/images/0'), setWith('sets/a/images/0')])).toEqual([
      'model-edit-1.glb',
      'model.glb',
      'pictures/b.png',
      'pictures/a.png',
      'masks/m.png',
      'normals/z.png',
      'normals/y.png',
      'references/r2',
      'reference-originals/r2',
      'references/r1',
      'sets/z/images/1',
      'sets/z/images/0',
      'sets/a/images/0',
    ]);
  });

  it('projects R13 a key named more than once is listed once, where it first appears', () => {
    const repeating = {
      ...project,
      originalModelBlobKey: 'model-edit-1.glb',
      generate: { referenceImages: [reference('pictures/a.png', 'references/r1'), reference('references/r1', 'masks/m.png')] },
    } as unknown as ProjectRecord;
    expect(referencedBlobKeys(repeating, [setWith('pictures/b.png', 'sets/s/images/0'), setWith('sets/s/images/0')])).toEqual([
      'model-edit-1.glb',
      'pictures/b.png',
      'pictures/a.png',
      'masks/m.png',
      'normals/z.png',
      'normals/y.png',
      'references/r1',
      'sets/s/images/0',
    ]);
  });

  it('projects R13 a project with a model only lists the model only', () => {
    const bare = { modelBlobKey: 'model.glb', pictures: [], generate: { referenceImages: [] } } as unknown as ProjectRecord;
    expect(referencedBlobKeys(bare, [])).toEqual(['model.glb']);
  });
});

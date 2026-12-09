// P4-S1: the one table of which files each record type owns.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dropOwnedFiles, PROJECT_FILE_OWNERS, type ProjectFileOwner } from '../../../src/projects/records/projectFiles';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';

const [pictureFiles, maskFiles, normalBaseFiles] = PROJECT_FILE_OWNERS as [ProjectFileOwner, ProjectFileOwner, ProjectFileOwner];

const recipe = (pictureId: string, base: string) => ({ pictureId, baseBlobKey: `normals/${base}.png` });

// Only the fields that name files, and those a drop touches, are given.
const project = {
  id: 'p',
  pictures: [{ id: 'a', blobKey: 'pictures/a.png' }, { id: 'b', blobKey: 'pictures/b.png' }],
  slots: [{ materialIndex: 0, pictureId: 'a' }, { materialIndex: 1, pictureId: 'b' }],
  masks: { labelsBlobKey: 'masks/m.png', roughPictureId: 'a' },
  normalRecipes: [recipe('a', 'one'), recipe('b', 'two')],
} as unknown as ProjectRecord;

const bare = { id: 'p', pictures: [], slots: [] } as unknown as ProjectRecord;

const forNewUvs = (from: ProjectRecord) => dropOwnedFiles(from, (owner, current) => owner.dropForNewUvs?.(current));
const forPicture = (from: ProjectRecord, id: string) => dropOwnedFiles(from, (owner, current) => owner.dropForPicture?.(current, id));

describe('which files a project owns (projects R3)', () => {
  it('projects R3 the owners are pictures, masks and normal bases, in that order, each with its folder', () => {
    expect(PROJECT_FILE_OWNERS.map((owner) => owner.prefix)).toEqual(['pictures/', 'masks/', 'normals/']);
  });

  it('projects R3 mask-mode R22 normal-reauthor R19 each owner lists the files its records name', () => {
    expect(PROJECT_FILE_OWNERS.map((owner) => owner.listKeys(project))).toEqual([['pictures/a.png', 'pictures/b.png'], ['masks/m.png'], ['normals/one.png', 'normals/two.png']]);
    expect(PROJECT_FILE_OWNERS.map((owner) => owner.listKeys(bare))).toEqual([[], [], []]);
  });

  it('projects R3 every listed file is inside the folder of its owner, so the sweep sees it', () => {
    for (const owner of PROJECT_FILE_OWNERS) for (const key of owner.listKeys(project)) expect(key.startsWith(owner.prefix)).toBe(true);
  });

  it('projects R3 the table imports only from records/ and nothing that names projection types', () => {
    const source = readFileSync('src/projects/records/projectFiles.ts', 'utf8');
    const imported = [...source.matchAll(/\bfrom\s+'([^']+)'|\bimport\s*\(?\s*'([^']+)'/g)].map((match) => match[1] ?? match[2]!);
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.filter((path) => !path.startsWith('./') || path === './savedSetRecord')).toEqual([]);
  });
});

describe('what new UVs drop (mask-mode R26, normal-reauthor R18)', () => {
  it('mask-mode R26 normal-reauthor R18 the masks and recipes fields go, labels first and then each base; the pictures and slots stay', () => {
    expect(pictureFiles.dropForNewUvs).toBeUndefined();
    const dropped = forNewUvs(project);
    expect(dropped.removedKeys).toEqual(['masks/m.png', 'normals/one.png', 'normals/two.png']);
    expect(Object.keys(dropped.project)).toEqual(['id', 'pictures', 'slots']);
    expect([dropped.project.pictures, dropped.project.slots]).toEqual([project.pictures, project.slots]);
    expect(project.masks).toBeDefined(); // the given record is not changed
  });

  it('mask-mode R26 normal-reauthor R18 a field that is not there, or is there as undefined, is absent afterwards and names no file', () => {
    for (const from of [bare, { ...bare, masks: undefined, normalRecipes: undefined } as unknown as ProjectRecord]) {
      const dropped = forNewUvs(from);
      expect(dropped.removedKeys).toEqual([]);
      expect(Object.keys(dropped.project)).toEqual(['id', 'pictures', 'slots']);
    }
  });
});

describe('what deleting a picture drops (textures R9, normal-reauthor R17)', () => {
  it('textures R9 normal-reauthor R17 the picture, its slots and its recipe go, the picture file named before the base', () => {
    const dropped = forPicture(project, 'a');
    expect(dropped.removedKeys).toEqual(['pictures/a.png', 'normals/one.png']);
    expect(dropped.project.pictures.map((picture) => picture.id)).toEqual(['b']);
    expect(dropped.project.slots.map((slot) => slot.pictureId)).toEqual(['b']);
    expect(dropped.project.normalRecipes).toEqual([recipe('b', 'two')]);
  });

  it('mask-mode R14 the masks record is not touched', () => {
    expect(maskFiles.dropForPicture).toBeUndefined();
    expect(forPicture(project, 'a').project.masks).toBe(project.masks);
  });

  it('normal-reauthor R17 only the base of the first matching recipe is named, and every recipe of the picture goes', () => {
    const twice = { ...project, normalRecipes: [recipe('b', 'two'), recipe('a', 'first'), recipe('a', 'second')] } as ProjectRecord;
    const dropped = normalBaseFiles.dropForPicture!(twice, 'a');
    expect(dropped.removedKeys).toEqual(['normals/first.png']);
    expect(dropped.project.normalRecipes).toEqual([recipe('b', 'two')]);
  });

  it('normal-reauthor R17 an emptied recipe list is removed, not left as []', () => {
    const one = { ...project, normalRecipes: [recipe('a', 'one')] } as ProjectRecord;
    expect('normalRecipes' in forPicture(one, 'a').project).toBe(false);
  });

  it('textures R9 an unknown picture names no file and drops nothing', () => {
    expect(forPicture(project, 'x')).toEqual({ project, removedKeys: [] });
    expect(forPicture(bare, 'x')).toStrictEqual({ project: bare, removedKeys: [] });
  });
});

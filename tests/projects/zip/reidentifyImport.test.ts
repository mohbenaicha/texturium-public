import { describe, expect, it } from 'vitest';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { reidentifyImport, type ImportedParts } from '../../../src/projects/zip/reidentifyImport';
import { omit, sampleProjectRecord } from '../projectFixtures';
import { brushTile, sampleNewSet } from '../store/storeFixtures';

const savedSet = (id: string, extra: Partial<SavedSetRecord> = {}): SavedSetRecord => ({ ...sampleNewSet(id), schemaVersion: 1, projectId: 'zip-project', ...extra });

function sampleParts(): ImportedParts {
  const first = savedSet('set-1', { baked: { textureKey: 'sets/set-1/bake.png', sizePx: 4096, at: '2026-10-18T10:00:00.000Z' } });
  return {
    project: sampleProjectRecord({ id: 'zip-project' }),
    sets: [first, savedSet('set-2')],
    tiles: [
      { setId: 'set-1', ...brushTile(0, 1, 2, 100) },
      { setId: 'set-2', ...brushTile(1, 0, 0, 200) },
    ],
  };
}

const IDS = { projectId: 'new-project', setIds: new Map([['set-1', 'new-1'], ['set-2', 'new-2']]) };

describe('reidentifyImport', () => {
  it('projects R12 the project and every set get the new ids, in the lists, the active set and each set\'s project link', () => {
    const { parts } = reidentifyImport(sampleParts(), IDS);
    expect(parts.project.id).toBe('new-project');
    expect(parts.project.setIds).toEqual(['new-1', 'new-2']);
    expect(parts.project.activeSetId).toBe('new-2');
    expect(parts.sets.map((set) => [set.id, set.projectId])).toEqual([
      ['new-1', 'new-project'],
      ['new-2', 'new-project'],
    ]);
  });

  it('projects R12 a set\'s files are re-pointed to its new folder: the returned image, the bake and the baked texture of the project', () => {
    const { parts } = reidentifyImport(sampleParts(), IDS);
    expect(parts.sets[0]!.returnedImage.blobKey).toBe('sets/new-1/returned.png');
    expect(parts.sets[0]!.baked?.textureKey).toBe('sets/new-1/bake.png');
    expect(parts.sets[1]!.baked).toBeUndefined();
    const baked = parts.project.textures.find((texture) => texture.source === 'baked');
    expect(baked).toMatchObject({ blobKey: 'sets/new-1/bake.png', setId: 'new-1' });
  });

  it('projects R12 files that belong to no set keep their keys: the model, file textures and reference images', () => {
    const { parts } = reidentifyImport(sampleParts(), IDS);
    expect(parts.project.modelBlobKey).toBe('model.glb');
    expect(parts.project.textures.filter((texture) => texture.source === 'file').map((texture) => [texture.blobKey, texture.setId])).toEqual([
      ['textures/Body-albedo.png', undefined],
      ['textures/Body-normal.png', undefined],
    ]);
    expect(parts.project.generate.referenceImages[0]!.blobKey).toBe('refs/ref-1.png');
  });

  it('projects R12 brush tiles move to the new set ids and keep their values', () => {
    const { parts } = reidentifyImport(sampleParts(), IDS);
    expect(parts.tiles.map((tile) => [tile.setId, tile.layerIndex, tile.tx, tile.ty])).toEqual([
      ['new-1', 0, 1, 2],
      ['new-2', 1, 0, 0],
    ]);
    expect(parts.tiles[0]!.halfFloats[0]).toBe(100);
  });

  it('projects R12 the mapper changes a key only when it starts with an old set folder, whole segment included', () => {
    const { mapKey } = reidentifyImport(sampleParts(), IDS);
    expect(mapKey('sets/set-1/returned.png')).toBe('sets/new-1/returned.png');
    expect(mapKey('sets/set-2/nested/bake-x.png')).toBe('sets/new-2/nested/bake-x.png');
    expect(mapKey('sets/set-10/returned.png')).toBe('sets/set-10/returned.png');
    expect(mapKey('sets/set-1')).toBe('sets/set-1');
    expect(mapKey('other/sets/set-1/a.png')).toBe('other/sets/set-1/a.png');
    expect(mapKey('model.glb')).toBe('model.glb');
  });

  it('projects R12 ids that swap places are each mapped once, so no key is moved twice', () => {
    const swapped = { projectId: 'p', setIds: new Map([['set-1', 'set-2'], ['set-2', 'set-1']]) };
    const { parts, mapKey } = reidentifyImport(sampleParts(), swapped);
    expect(mapKey('sets/set-1/a.png')).toBe('sets/set-2/a.png');
    expect(mapKey('sets/set-2/a.png')).toBe('sets/set-1/a.png');
    expect(parts.sets.map((set) => [set.id, set.returnedImage.blobKey])).toEqual([
      ['set-2', 'sets/set-2/returned.png'],
      ['set-1', 'sets/set-1/returned.png'],
    ]);
  });

  it('projects R12 a set with no new id keeps its id and files, while the project still gets its new id', () => {
    const { parts, mapKey } = reidentifyImport(sampleParts(), { projectId: 'p', setIds: new Map([['set-1', 'new-1']]) });
    expect(parts.sets.map((set) => set.id)).toEqual(['new-1', 'set-2']);
    expect(parts.sets[1]!.projectId).toBe('p');
    expect(mapKey('sets/set-2/a.png')).toBe('sets/set-2/a.png');
    expect(parts.project.activeSetId).toBe('set-2');
  });

  it('projects R12 a project without an active set stays without one', () => {
    const base = sampleParts();
    const { parts } = reidentifyImport({ ...base, project: omit(base.project, 'activeSetId') }, IDS);
    expect(parts.project).not.toHaveProperty('activeSetId');
  });

  it('projects R12 an empty import is returned as empty parts under the new project id', () => {
    const base = sampleParts();
    const { parts } = reidentifyImport({ project: { ...base.project, setIds: [], textures: [], generate: { ...base.project.generate, referenceImages: [] } }, sets: [], tiles: [] }, IDS);
    expect(parts).toMatchObject({ project: { id: 'new-project', setIds: [], textures: [] }, sets: [], tiles: [] });
  });

  it('projects R12 the records it was given are left as they were', () => {
    const input = sampleParts();
    const before = structuredClone({ project: input.project, sets: input.sets });
    reidentifyImport(input, IDS);
    expect({ project: input.project, sets: input.sets }).toEqual(before);
    expect(input.tiles.map((tile) => tile.setId)).toEqual(['set-1', 'set-2']);
  });
});

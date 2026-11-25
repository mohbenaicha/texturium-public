import { describe, expect, it } from 'vitest';
import { migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { normalBaseBlobKey } from '../../../src/projects/records/normalRecipeRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';
import { roundTripped, sampleProjectRecord } from '../projectFixtures';

type Json = Record<string, unknown>;

const normalPicture = (id: string): Json => ({
  id, channel: 'normal', blobKey: `pictures/${id}.png`, width: 1024, height: 1024, createdAt: '2026-11-24T10:00:00.000Z',
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' },
});
const recipe = (pictureId: string, patch: Json = {}): Json => ({
  pictureId, baseBlobKey: normalBaseBlobKey(`base-${pictureId}`), baseKind: 'height', params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 }, createdAt: '2026-11-24T10:00:01.000Z', ...patch,
});
const withRecipes = (recipes: unknown, pictures: Json[] = [normalPicture('pic-n1'), normalPicture('pic-n2')]): Json => {
  const raw = roundTripped(sampleProjectRecord()) as Json;
  (raw['pictures'] as Json[]).push(...pictures);
  if (recipes !== undefined) raw['normalRecipes'] = recipes;
  return raw;
};
const read = (raw: Json) => migrateProjectRecord(raw);
const failureOf = (raw: Json) => {
  const result = read(raw);
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

describe('the normal recipes of a project record (normal-reauthor R19)', () => {
  it('normal-height-edit R14 the project schema is 7 and a version 5 project reads with no recipes', () => {
    expect(PROJECT_SCHEMA_VERSION).toBe(7);
    const result = read({ ...(roundTripped(sampleProjectRecord()) as Json), schemaVersion: 5 });
    expect(result.ok && result.value.schemaVersion).toBe(7);
    expect(result.ok && (result.value.normalRecipes ?? [])).toEqual([]);
  });

  it('normal-height-edit R14 a version 6 recipe becomes a normal recipe with sharpness 0', () => {
    const old = recipe('pic-n1', { baseKind: undefined, params: { slopeDeg: 60, seamRadius: 8.5, seamFlatten: 20 } });
    const result = read({ ...withRecipes([old]), schemaVersion: 6 });
    expect(result.ok && result.value.normalRecipes).toEqual([recipe('pic-n1', { baseKind: 'normal', params: { slopeDeg: 60, seamRadius: 8.5, seamFlatten: 20, sharpness: 0 } })]);
  });

  it('normal-height-edit R14 recipes read back equal, of either kind', () => {
    const second = recipe('pic-n2', { baseKind: 'normal', params: { slopeDeg: 60, seamRadius: 8.5, seamFlatten: 0, sharpness: 0 } });
    const result = read(withRecipes([recipe('pic-n1', { params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 1.25 } }), second]));
    expect(result.ok && result.value.normalRecipes).toEqual([recipe('pic-n1', { params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 1.25 } }), second]);
  });

  it('normal-height-edit R14 a missing baseKind reads as normal, and a normal recipe\'s sharpness is forced to 0', () => {
    const result = read(withRecipes([recipe('pic-n1', { baseKind: undefined, params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 0, sharpness: 1.5 } })]));
    expect(result.ok && result.value.normalRecipes?.[0]).toMatchObject({ baseKind: 'normal', params: { sharpness: 0 } });
  });

  it('normal-height-edit R14 an unknown baseKind is refused as corrupt', () => {
    expect(failureOf(withRecipes([recipe('pic-n1', { baseKind: 'bump' })])).code).toBe('corrupt');
  });

  it('normal-reauthor R19 params are clamped to their ranges and steps on read, and a bad value takes the default', () => {
    const result = read(withRecipes([recipe('pic-n1', { params: { slopeDeg: 200, seamRadius: 'wide', seamFlatten: 50.4, sharpness: 2.71 } })]));
    expect(result.ok && result.value.normalRecipes?.[0]?.params).toEqual({ slopeDeg: 80, seamRadius: 4, seamFlatten: 50, sharpness: 2 });
  });

  it('normal-reauthor R19 a recipe for a picture that does not exist is refused as corrupt', () => {
    expect(failureOf(withRecipes([recipe('pic-ghost')])).code).toBe('corrupt');
  });

  it('normal-reauthor R19 a recipe for a picture that is not a generated normal map is refused as corrupt', () => {
    expect(failureOf(withRecipes([recipe('pic-1')])).code).toBe('corrupt'); // the fixture's albedo bake
  });

  it('normal-reauthor R19 two recipes for one picture are refused as corrupt', () => {
    expect(failureOf(withRecipes([recipe('pic-n1'), recipe('pic-n1', { baseBlobKey: normalBaseBlobKey('other') })])).code).toBe('corrupt');
  });

  it('normal-reauthor R19 a base key outside normals/, a missing field and a non-list are refused as corrupt', () => {
    expect(failureOf(withRecipes([recipe('pic-n1', { baseBlobKey: 'pictures/pic-n1.png' })])).code).toBe('corrupt');
    expect(failureOf(withRecipes([recipe('pic-n1', { baseBlobKey: undefined })])).code).toBe('corrupt');
    expect(failureOf(withRecipes([recipe('pic-n1', { createdAt: 'yesterday' })])).code).toBe('corrupt');
    expect(failureOf(withRecipes('recipes')).code).toBe('corrupt');
  });

  it('normal-reauthor R19 the base blobs of the recipes are among the blob keys an export carries', () => {
    const result = read(withRecipes([recipe('pic-n1'), recipe('pic-n2')]));
    expect(result.ok && [...referencedBlobKeys(result.value, [])]).toEqual(expect.arrayContaining([normalBaseBlobKey('base-pic-n1'), normalBaseBlobKey('base-pic-n2')]));
  });
});

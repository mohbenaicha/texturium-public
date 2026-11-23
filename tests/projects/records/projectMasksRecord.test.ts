import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { masksBlobKey } from '../../../src/projects/records/projectMasksRecord';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';
import { roundTripped, sampleProjectRecord } from '../projectFixtures';

type Json = Record<string, unknown>;

const row = (label: number, patch: Json = {}): Json => ({
  label, name: `part ${label}`, description: 'd', location: 'l', defaultMaterial: 'Steel', top3: ['Steel', 'Iron', 'Tin'], matchKind: 'embedding', material: 'Steel', rough: 0.4, metal: 1, height: 0, ...patch,
});
const masks = (patch: Json = {}): Json => ({
  setId: 'set-2',
  albedoPictureId: 'pic-1',
  size: 2048,
  labelsBlobKey: masksBlobKey('m1'),
  roughPictureId: 'pic-r',
  metalPictureId: 'pic-m',
  componentIds: ['set-2#0', 'set-2#1', 'set-2#2'],
  core: { source: 'model', palette: paletteFor(3), feather: 1, rows: [row(0), row(1), row(2)] },
  createdAt: 1_700_000_000_000,
  ...patch,
});
const picture = (id: string, channel: string, origin: Json): Json => ({ id, channel, blobKey: `pictures/${id}.png`, width: 2048, height: 2048, createdAt: '2026-11-20T10:00:00.000Z', origin });
const withMasks = (maskPatch: Json | null = {}, extraPictures = true): Json => {
  const raw = roundTripped(sampleProjectRecord()) as Json;
  if (maskPatch !== null) raw['masks'] = masks(maskPatch);
  if (extraPictures) (raw['pictures'] as Json[]).push(picture('pic-r', 'rough', { kind: 'masks', setId: 'set-2' }), picture('pic-m', 'metal', { kind: 'masks', setId: 'set-2' }));
  return raw;
};
const read = (raw: Json) => migrateProjectRecord(raw);
const failureOf = (raw: Json) => {
  const result = read(raw);
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

describe('the project masks record (mask-mode R22)', () => {
  it('mask-mode R22 the project schema is 5 and a version 3 project (no masks) reads as before', () => {
    expect(PROJECT_SCHEMA_VERSION).toBe(5);
    const result = read({ ...(roundTripped(sampleProjectRecord()) as Json), schemaVersion: 3 });
    expect(result.ok && result.value.schemaVersion).toBe(5);
    expect(result.ok && 'masks' in result.value).toBe(false);
  });

  it('mask-mode R22 a project with a masks record reads back equal, with the owned pictures and the masks origin', () => {
    const raw = withMasks();
    const result = read(raw);
    expect(result.ok && result.value.masks).toEqual(masks());
    expect(result.ok && result.value.pictures.at(-1)?.origin).toEqual({ kind: 'masks', setId: 'set-2' });
  });

  it('mask-mode R12 rows saved without a height field are read with height 0', () => {
    const rows = [0, 1, 2].map((label) => {
      const withoutHeight: Json & { height?: number } = { ...row(label) };
      delete withoutHeight.height;
      return withoutHeight;
    });
    const result = read(withMasks({ core: { source: 'model', palette: paletteFor(3), feather: 1, rows } }));
    expect(result.ok && result.value.masks?.core.rows.map((r) => r.height)).toEqual([0, 0, 0]);
  });

  it('mask-mode R22 a picture the record names that no longer exists reads as null', () => {
    const result = read(withMasks({ roughPictureId: 'gone' }));
    expect(result.ok && result.value.masks?.roughPictureId).toBeNull();
    expect(result.ok && result.value.masks?.metalPictureId).toBe('pic-m');
  });

  it.each([
    ['a size under 1024', { size: 512 }],
    ['a size over 4096', { size: 8192 }],
    ['a labels key outside masks/', { labelsBlobKey: 'pictures/x.png' }],
    ['a palette and rows of different lengths', { core: { source: 'model', palette: paletteFor(3), feather: 1, rows: [row(0), row(1)] } }],
    ['one material only', { core: { source: 'model', palette: paletteFor(1), feather: 1, rows: [row(0)] } }],
    ['an empty set id', { setId: '' }],
    ['no core', { core: null }],
  ] as const)('mask-mode R22 %s is corrupt', (_name, patch) => {
    expect(failureOf(withMasks(patch)).code).toBe('corrupt');
  });

  it('mask-mode R22 the labels file is one of the files a project export carries', () => {
    const result = read(withMasks());
    if (!result.ok) throw new Error('read failed');
    expect(referencedBlobKeys(result.value, [])).toContain(masksBlobKey('m1'));
  });

  it('mask-mode R22 the blob key of a labels file is masks/<id>.png', () => {
    expect(masksBlobKey('abc')).toBe('masks/abc.png');
  });
});

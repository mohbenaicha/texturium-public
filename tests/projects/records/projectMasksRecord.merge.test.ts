import { describe, expect, it } from 'vitest';
import { migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { masksBlobKey } from '../../../src/projects/records/projectMasksRecord';
import { paletteForRecord } from '../../../src/materialMasks/palette/paletteForRecord';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';
import { roundTripped, sampleProjectRecord } from '../projectFixtures';

type Json = Record<string, unknown>;

const row = (label: number): Json => ({
  label, name: `part ${label}`, description: 'd', location: 'l', defaultMaterial: 'Steel', top3: ['Steel'], matchKind: 'embedding', material: 'Steel', rough: 0.4, metal: 1, height: 0,
});
const ids = (count: number): string[] => Array.from({ length: count }, (_, k) => `set-2#${k}`);
const masks = (count: number, patch: Json = {}): Json => ({
  setId: 'set-2',
  albedoPictureId: 'pic-1',
  size: 2048,
  labelsBlobKey: masksBlobKey('m1'),
  roughPictureId: null,
  metalPictureId: null,
  componentIds: ids(count),
  core: { source: 'model', palette: paletteForRecord(count), feather: 1, rows: Array.from({ length: count }, (_, k) => row(k)) },
  createdAt: 1_700_000_000_000,
  ...patch,
});
const withMasks = (maskValue: Json, schemaVersion: number = PROJECT_SCHEMA_VERSION): Json => ({ ...(roundTripped(sampleProjectRecord()) as Json), schemaVersion, masks: maskValue });
const read = (raw: Json) => migrateProjectRecord(raw);

describe('the project masks record at schema 5 and later (mask-mode R13, R22)', () => {
  it('mask-mode R22 the project schema is past 6 (5 added componentIds, 6 added normal recipes)', () => {
    expect(PROJECT_SCHEMA_VERSION).toBe(8);
  });

  it('mask-mode R22 a record of 32 rows with component ids reads back equal', () => {
    const raw = masks(32);
    const result = read(withMasks(raw));
    expect(result.ok && result.value.masks).toEqual(raw);
  });

  it('mask-mode R22 33 rows are corrupt', () => {
    const result = read(withMasks(masks(32, { componentIds: ids(33), core: { source: 'model', palette: paletteForRecord(32), feather: 1, rows: Array.from({ length: 33 }, (_, k) => row(k)) } })));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('mask-mode R22 a record whose component ids are fewer, repeated or empty is corrupt', () => {
    expect(read(withMasks(masks(3, { componentIds: ['a', 'b'] }))).ok).toBe(false);
    expect(read(withMasks(masks(3, { componentIds: ['a', 'a', 'b'] }))).ok).toBe(false);
    expect(read(withMasks(masks(3, { componentIds: ['a', '', 'b'] }))).ok).toBe(false);
  });

  it('mask-mode R22 a schema 4 project (10 rows, no componentIds) migrates and gets ids <setId>#<label>', () => {
    const old = masks(10);
    delete old['componentIds'];
    const result = read(withMasks(old, 4));
    expect(result.ok && result.value.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(result.ok && result.value.masks?.componentIds).toEqual(ids(10));
  });

  it('mask-mode R13 a record whose source albedo is the model\'s own reads with albedoPictureId null; an empty string is corrupt', () => {
    const own = read(withMasks(masks(3, { albedoPictureId: null })));
    expect(own.ok && own.value.masks?.albedoPictureId).toBeNull();
    expect(read(withMasks(masks(3, { albedoPictureId: '' }))).ok).toBe(false);
  });

  it('mask-mode R22 a 32-row palette must be the shared ten then the generated table; another colour is corrupt', () => {
    const palette = paletteForRecord(32).map((entry, k) => (k === 20 ? { ...entry, hex: '#123456' } : entry));
    const result = read(withMasks(masks(32, { core: { source: 'model', palette, feather: 1, rows: Array.from({ length: 32 }, (_, k) => row(k)) } })));
    expect(result.ok).toBe(false);
  });

  it('mask-mode R22 a project made by the schema-5 app is refused by a reader of schema 4 or lower (schema-too-new above the current)', () => {
    const result = read(withMasks(masks(3), PROJECT_SCHEMA_VERSION + 1));
    expect(!result.ok && result.error.code).toBe('schema-too-new');
  });

  it('mask-mode R22 the labels file of a merged record is still one of the files an export carries', () => {
    const result = read(withMasks(masks(12)));
    if (!result.ok) throw new Error('read failed');
    expect(referencedBlobKeys(result.value, [])).toContain(masksBlobKey('m1'));
  });
});

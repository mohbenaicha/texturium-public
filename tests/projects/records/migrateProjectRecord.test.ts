import { describe, expect, it } from 'vitest';
import { applyMigrationSteps, migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { omit, roundTripped, sampleProjectRecord } from '../projectFixtures';

const REMOVE = Symbol('remove');
type Path = (string | number)[];

// Changes (or removes) one value deep inside a plain JSON structure.
function setAt(root: unknown, path: Path, value: unknown): void {
  let holder = root as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) holder = holder[step] as Record<string | number, unknown>;
  const last = path[path.length - 1]!;
  if (value === REMOVE) delete holder[last];
  else holder[last] = value;
}

const failureOf = (raw: unknown) => {
  const result = migrateProjectRecord(raw);
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

describe('migrateProjectRecord', () => {
  it('R3 a stored project comes back equal after a round trip through JSON', () => {
    const record = sampleProjectRecord();
    const result = migrateProjectRecord(roundTripped(record));
    expect(result).toEqual({ ok: true, value: record });
  });

  it('R3 optional parts may be missing: no active set, thumbnail, unwrap report, pictures or slots', () => {
    const base = sampleProjectRecord();
    const record = { ...omit(base, 'activeSetId', 'thumbnailKey'), mesh: omit(base.mesh, 'unwrap'), setIds: [], pictures: [], slots: [] };
    expect(migrateProjectRecord(roundTripped(record))).toEqual({ ok: true, value: record });
  });

  it('R16 a project stored before the atlas size existed reads as 2K, and a stored atlas size is kept', () => {
    const raw = roundTripped(sampleProjectRecord()) as { generate: Record<string, unknown> };
    raw.generate['atlasKey'] = '4K';
    const kept = migrateProjectRecord(raw);
    expect(kept.ok && kept.value.generate.atlasKey).toBe('4K');
    delete raw.generate['atlasKey'];
    const legacy = migrateProjectRecord(raw);
    expect(legacy.ok && legacy.value.generate.atlasKey).toBe('2K');
  });

  it('R3 a stored name is trimmed when read, and a name of exactly 120 characters is kept', () => {
    const padded = migrateProjectRecord({ ...(roundTripped(sampleProjectRecord()) as object), name: '  Helmet  ' });
    expect(padded.ok && padded.value.name).toBe('Helmet');
    const longest = migrateProjectRecord({ ...(roundTripped(sampleProjectRecord()) as object), name: 'x'.repeat(120) });
    expect(longest.ok && longest.value.name).toHaveLength(120);
  });

  it('R3 fields a future version added, at any level, are ignored', () => {
    const raw = roundTripped(sampleProjectRecord());
    setAt(raw, ['futureThing'], { a: 1 });
    setAt(raw, ['mesh', 'extra'], true);
    setAt(raw, ['pictures', 0, 'extra'], 'x');
    setAt(raw, ['pictures', 0, 'origin', 'extra'], 'x');
    setAt(raw, ['slots', 0, 'extra'], 'x');
    setAt(raw, ['generate', 'extra'], 3);
    setAt(raw, ['generate', 'referenceImages', 0, 'extra'], 4);
    const result = migrateProjectRecord(raw);
    expect(result).toEqual({ ok: true, value: sampleProjectRecord() });
  });

  it.each(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'auto', 'some-new-level'])('R3 a stored quality level %s is kept as it is', (quality) => {
    const record = sampleProjectRecord();
    const result = migrateProjectRecord(roundTripped({ ...record, generate: { ...record.generate, quality } }));
    expect(result.ok && result.value.generate.quality).toBe(quality);
  });

  it('R4 a project saved by a newer app is refused with schema-too-new and its version in the message', () => {
    const error = failureOf({ ...(roundTripped(sampleProjectRecord()) as object), schemaVersion: PROJECT_SCHEMA_VERSION + 1 });
    expect(error.code).toBe('schema-too-new');
    expect(error.message).toContain(String(PROJECT_SCHEMA_VERSION + 1));
  });

  it('textures R22 a project of version 1 is refused with schema-too-old and the message to delete it', () => {
    const error = failureOf({ ...(roundTripped(sampleProjectRecord()) as object), schemaVersion: 1 });
    expect(error.code).toBe('schema-too-old');
    expect(error.message).toBe('This project was made by an older version of the app and cannot be opened. Delete it.');
  });

  it('textures R17 a bad picture makes the project corrupt, a bad slot is ignored', () => {
    const bad = roundTripped(sampleProjectRecord());
    setAt(bad, ['pictures', 0, 'width'], 0);
    expect(failureOf(bad).message).toContain('pictures[0].width');
    const slots = roundTripped(sampleProjectRecord());
    setAt(slots, ['slots', 0, 'pictureId'], 'unknown');
    const read = migrateProjectRecord(slots);
    expect(read.ok && read.value.slots).toEqual([]);
  });

  it('R3 anything that is not a record with a whole, positive version is corrupt', () => {
    for (const raw of [null, undefined, 'text', 42, [], {}, { schemaVersion: '1' }, { schemaVersion: 1.5 }, { schemaVersion: 0 }, { schemaVersion: -1 }]) {
      expect(failureOf(raw).code, JSON.stringify(raw)).toBe('corrupt');
    }
  });

  const damages: [field: string, path: Path, value: unknown][] = [
    ['id', ['id'], REMOVE],
    ['id', ['id'], ''],
    ['name', ['name'], 5],
    ['name', ['name'], ''],
    ['name', ['name'], '   '],
    ['name', ['name'], 'x'.repeat(121)],
    ['createdAt', ['createdAt'], 'yesterday'],
    ['updatedAt', ['updatedAt'], REMOVE],
    ['mesh', ['mesh'], REMOVE],
    ['mesh.uvSource', ['mesh', 'uvSource'], 'magic'],
    ['mesh.triangleCount', ['mesh', 'triangleCount'], -3],
    ['mesh.vertexCount', ['mesh', 'vertexCount'], 1.5],
    ['mesh.unwrap', ['mesh', 'unwrap'], { ms: 3 }],
    ['modelBlobKey', ['modelBlobKey'], '../model.glb'],
    ['pictures', ['pictures'], 'none'],
    ['pictures[0].channel', ['pictures', 0, 'channel'], 'height'],
    ['pictures[0].origin', ['pictures', 0, 'origin'], { kind: 'upload' }],
    ['pictures[0].blobKey', ['pictures', 0, 'blobKey'], '/abs/bake.png'],
    ['pictures[0].width', ['pictures', 0, 'width'], 0],
    ['pictures[0].createdAt', ['pictures', 0, 'createdAt'], 'long ago'],
    ['generate', ['generate'], REMOVE],
    ['generate.provider', ['generate', 'provider'], 'stability'],
    ['generate.resolutionKey', ['generate', 'resolutionKey'], '8K'],
    ['generate.atlasKey', ['generate', 'atlasKey'], '8K'],
    ['generate.atlasKey', ['generate', 'atlasKey'], '2.8K'], // an output size only (generate R16)
    ['generate.quality', ['generate', 'quality'], ''],
    ['generate.quality', ['generate', 'quality'], 3],
    ['generate.quality', ['generate', 'quality'], REMOVE],
    ['generate.channel', ['generate', 'channel'], 'normal'],
    ['generate.referenceImages[0].blobKey', ['generate', 'referenceImages', 0, 'blobKey'], 'refs/../../x.png'],
    ['setIds', ['setIds'], ['set-1', 7]],
    ['activeSetId', ['activeSetId'], 7],
    ['thumbnailKey', ['thumbnailKey'], 'a\\b.jpg'],
  ];

  it.each(damages)('R3 a stored record with a bad %s is corrupt and the message names it', (field, path, value) => {
    const raw = roundTripped(sampleProjectRecord());
    setAt(raw, path, value);
    const error = failureOf(raw);
    expect(error.code).toBe('corrupt');
    expect(error.message).toContain(field);
  });
});

describe('applyMigrationSteps', () => {
  const stepTo2 = (record: Record<string, unknown>) => ({ ...record, renamed: record['name'] });
  const stepTo3 = (record: Record<string, unknown>) => ({ ...record, flag: true });

  it('R3 a record from an older version is upgraded one step at a time to the current version', () => {
    const result = applyMigrationSteps({ schemaVersion: 1, name: 'a' }, 3, { 1: stepTo2, 2: stepTo3 });
    expect(result).toEqual({ ok: true, value: { schemaVersion: 3, name: 'a', renamed: 'a', flag: true } });
  });

  it('R3 a step that changes a nested value and then fails leaves the stored record as it was', () => {
    const raw = { schemaVersion: 1, mesh: { name: 'helmet' } };
    const damaging = (record: Record<string, unknown>) => {
      (record['mesh'] as { name: string }).name = 'changed';
      throw new Error('step failed');
    };
    expect(applyMigrationSteps(raw, 2, { 1: damaging }).ok).toBe(false);
    expect(raw).toEqual({ schemaVersion: 1, mesh: { name: 'helmet' } });
  });

  it('R3 a record already at the current version passes through untouched', () => {
    const raw = { schemaVersion: 2, name: 'a' };
    expect(applyMigrationSteps(raw, 2, { 1: stepTo2 })).toEqual({ ok: true, value: raw });
  });

  it('R3 each step is given a copy, so the stored original is not changed', () => {
    const raw = { schemaVersion: 1, name: 'a' };
    applyMigrationSteps(raw, 2, { 1: (record) => Object.assign(record, { changed: true }) });
    expect(raw).toEqual({ schemaVersion: 1, name: 'a' });
  });

  it('R3 a missing step in the chain, or a step that throws, makes the record corrupt', () => {
    const missing = applyMigrationSteps({ schemaVersion: 1 }, 3, { 2: stepTo3 });
    const throwing = applyMigrationSteps({ schemaVersion: 1 }, 2, { 1: () => { throw new Error('bad'); } });
    expect(missing).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    expect(throwing).toMatchObject({ ok: false, error: { code: 'corrupt' } });
  });

  it('R4 a newer record is refused before any step runs', () => {
    let ran = false;
    const result = applyMigrationSteps({ schemaVersion: 4 }, 3, { 1: (r) => ((ran = true), r) });
    expect(result).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
    expect(ran).toBe(false);
  });
});

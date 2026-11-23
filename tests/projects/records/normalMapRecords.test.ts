import { describe, expect, it } from 'vitest';
import { migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { roundTripped, sampleProjectRecord } from '../projectFixtures';

type Json = Record<string, unknown>;
const stored = (patch: (raw: Json) => void): Json => {
  const raw = roundTripped(sampleProjectRecord()) as Json;
  patch(raw);
  return raw;
};
const generateOf = (raw: unknown) => {
  const result = migrateProjectRecord(raw);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.generate;
};

describe('normal-map record fields', () => {
  it('normal-map R14 the project schema moved up by one for the normal channel', () => {
    expect(PROJECT_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
  });

  it('normal-map R1 a project saved before the change (schema 2, no normalDetail) reads as albedo with Detail 2', () => {
    const raw = stored((r) => {
      r['schemaVersion'] = 2;
      delete (r['generate'] as Json)['normalDetail'];
    });
    const result = migrateProjectRecord(raw);
    expect(result.ok && result.value.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(generateOf(raw)).toMatchObject({ channel: 'albedo', normalDetail: 2 });
  });

  it.each(['albedo', 'normal', 'metal-rough'] as const)('normal-map R1 the %s channel survives a round trip', (channel) => {
    const raw = stored((r) => {
      (r['generate'] as Json)['channel'] = channel;
    });
    expect(generateOf(raw).channel).toBe(channel);
  });

  it.each(['roughness', 'metalness', 'bogus', 7, null])('normal-map R1 an unknown stored channel %s reads as albedo', (value) => {
    const raw = stored((r) => {
      (r['generate'] as Json)['channel'] = value;
    });
    expect(generateOf(raw).channel).toBe('albedo');
  });

  it.each([[1, 1], [2, 2], [3, 3], [4, 4], [0, 1], [9, 4], [2.6, 3], ['x', 2], [null, 2]])('normal-map R5 a stored Detail of %s reads as %s', (value, expected) => {
    const raw = stored((r) => {
      (r['generate'] as Json)['normalDetail'] = value;
    });
    expect(generateOf(raw).normalDetail).toBe(expected);
  });

  it('normal-map R10 a normal map made from the model\'s own albedo keeps a null source picture through a round trip', () => {
    const origin = { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gpt-image-2.5-sunburst' };
    const raw = stored((r) => {
      (r['pictures'] as Json[]).push({ id: 'pic-3', channel: 'normal', blobKey: 'pictures/pic-3.png', width: 1024, height: 1024, createdAt: '2026-11-20T10:00:00.000Z', origin });
    });
    const result = migrateProjectRecord(raw);
    expect(result.ok && result.value.pictures[1]).toMatchObject({ id: 'pic-3', origin });
  });

  it('normal-map R10 a picture made by the generate step keeps its origin through a round trip', () => {
    const origin = { kind: 'generate', channel: 'normal', sourcePictureId: 'pic-1', detail: 3, modelId: 'gpt-image-2.5-sunburst' };
    const raw = stored((r) => {
      (r['pictures'] as Json[]).push({ id: 'pic-2', channel: 'normal', blobKey: 'pictures/pic-2.png', width: 1024, height: 1024, createdAt: '2026-11-20T10:00:00.000Z', origin });
    });
    const result = migrateProjectRecord(raw);
    expect(result.ok && result.value.pictures[1]).toMatchObject({ id: 'pic-2', channel: 'normal', origin });
  });
});

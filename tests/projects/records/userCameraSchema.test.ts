import { describe, expect, it } from 'vitest';
import { migrateProjectRecord } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { roundTripped, sampleProjectRecord } from '../projectFixtures';

type Json = Record<string, unknown> & { generate: Record<string, unknown> };
const settings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const camera = { azimuthDeg: 30, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
const customPlan = { sheets: [{ cameras: [0], settings }], aux: null, userCameras: [camera] };
const stored = (schemaVersion: number, generate: Record<string, unknown> = {}) => {
  const raw = roundTripped(sampleProjectRecord()) as Json;
  return { ...raw, schemaVersion, generate: { ...raw.generate, ...generate } };
};

describe('the project schema with user cameras (custom-cameras R2)', () => {
  it('custom-cameras R2 the project schema is 8 and a version 7 project reads unchanged', () => {
    expect(PROJECT_SCHEMA_VERSION).toBe(8);
    const read = migrateProjectRecord(stored(7));
    expect(read).toEqual({ ok: true, value: { ...sampleProjectRecord(), schemaVersion: 8 } });
  });

  it('custom-cameras R2 a plan with user cameras is kept', () => {
    const read = migrateProjectRecord(stored(8, { customPlan }));
    expect(read.ok && read.value.generate.customPlan).toEqual(customPlan);
  });

  it('custom-cameras R2 a bad user camera makes the project corrupt and names the field', () => {
    const read = migrateProjectRecord(stored(8, { customPlan: { ...customPlan, userCameras: [{ ...camera, halfInRadii: 0 }] } }));
    expect(read.ok).toBe(false);
    expect(!read.ok && read.error.code).toBe('corrupt');
    expect(!read.ok && read.error.message).toContain('customPlan.userCameras[0].halfInRadii');
  });
});

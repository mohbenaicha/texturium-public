import { describe, expect, it } from 'vitest';
import { migrateSavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { omit, roundTripped } from '../projectFixtures';
import { sampleNewSet } from '../store/storeFixtures';

const stored = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: 1,
  projectId: 'p1',
  ...(roundTripped(sampleNewSet('set-1')) as Record<string, unknown>),
  ...overrides,
});

describe('stored projection set records', () => {
  it('R4 a stored set reads back equal, including optional prompt and bake parts', () => {
    const raw = stored({ enhancedPrompt: 'richer', baked: { textureKey: 'sets/set-1/bake.png', sizePx: 4096, at: '2026-10-18T11:00:00.000Z' }, status: 'needs-rebake' });
    const result = migrateSavedSetRecord(raw);
    expect(result).toEqual({ ok: true, value: raw });
  });

  it('R4 fields we do not know are dropped, at the top and inside the parts the store checks', () => {
    const raw = stored({ futureField: 1, returnedImage: { ...sampleNewSet('set-1').returnedImage, extra: true } });
    const result = migrateSavedSetRecord(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).not.toHaveProperty('futureField');
      expect(result.value.returnedImage).not.toHaveProperty('extra');
    }
  });

  it('R4 layer values are clamped to 0..1 on load', () => {
    const result = migrateSavedSetRecord(stored({ layerValues: { v: [-1, 2, 0.5, 0.5, 0.5, 0.5] } }));
    expect(result.ok && result.value.layerValues.v).toEqual([0, 1, 0.5, 0.5, 0.5, 0.5]);
  });

  it('R4 a layer value list with a missing slot is corrupt, not loaded with an undefined weight', () => {
    const result = migrateSavedSetRecord(stored({ layerValues: { v: [0.5, , 0.5, 0.5, 0.5, 0.5] } }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('R4 a wrong or missing field is corrupt and the message names it', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['id', omit(stored(), 'id') as Record<string, unknown>],
      ['projectId', stored({ projectId: '' })],
      ['createdAt', stored({ createdAt: 'yesterday' })],
      ['provider', stored({ provider: 'nobody' })],
      ['status', stored({ status: 'done' })],
      ['layerValues.v', stored({ layerValues: { v: [0.5, 0.5] } })],
      ['layerValues.v[2]', stored({ layerValues: { v: [0.5, 0.5, 'x', 0.5, 0.5, 0.5] } })],
      ['returnedImage.blobKey', stored({ returnedImage: { ...sampleNewSet('s').returnedImage, blobKey: '../x.png' } })],
      ['atlas', stored({ atlas: 'big' })],
      ['cameras', stored({ cameras: {} })],
      ['selection', omit(stored(), 'selection') as Record<string, unknown>],
      ['baked.textureKey', stored({ baked: { textureKey: '/abs.png', sizePx: 1024, at: '2026-10-18T11:00:00.000Z' } })],
    ];
    for (const [field, raw] of cases) {
      const result = migrateSavedSetRecord(raw);
      expect(result.ok, field).toBe(false);
      if (!result.ok) {
        expect(result.error.code, field).toBe('corrupt');
        expect(result.error.message, field).toContain(field);
      }
    }
  });

  it('R4 a set saved by a newer app is refused before any field is read', () => {
    const result = migrateSavedSetRecord({ schemaVersion: 99, nothing: 'else' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('schema-too-new');
  });
});

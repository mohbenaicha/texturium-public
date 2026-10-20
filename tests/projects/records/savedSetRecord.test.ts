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

  it('R49 the atlas keeps the square side of every camera, the layout kind, the shrink share and the dropped aux views', () => {
    const atlas = { sizePx: 2048, cameraIds: ['c0', 'c1'], squarePx: [900, 700], layout: 'square', shrinkShare: 0.5, droppedAuxIds: ['aux-3'] };
    const result = migrateSavedSetRecord(stored({ atlas }));
    expect(result.ok && result.value.atlas).toEqual(atlas);
  });

  it('R49 the shrink share is pulled back into 0..1 on load', () => {
    const base = { sizePx: 2048, cameraIds: ['c0', 'c1'], squarePx: [900, 700], layout: 'trimmed', droppedAuxIds: [] };
    const result = migrateSavedSetRecord(stored({ atlas: { ...base, shrinkShare: 3 } }));
    expect(result.ok && result.value.atlas.shrinkShare).toBe(1);
  });

  it('R49 a set saved with the earlier atlas shape (tile sizes, no trim rectangles) is corrupt, not loaded', () => {
    const legacyAtlas = { sizePx: 2048, cameraIds: ['c0'], tilePx: { core: [820], aux: 400 } };
    const result = migrateSavedSetRecord(stored({ atlas: legacyAtlas }));
    expect(!result.ok && result.error.code).toBe('corrupt');
    const withoutTrim = (roundTripped(sampleNewSet('set-1')) as { cameras: Record<string, unknown>[] }).cameras.map((camera) => omit(camera, 'trimRect'));
    const second = migrateSavedSetRecord(stored({ cameras: withoutTrim }));
    expect(!second.ok && second.error.message).toContain('trimRect');
  });

  it('R49 an atlas with no cameras, or with a different number of square sides than cameras, is corrupt', () => {
    const base = { sizePx: 2048, layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] };
    const empty = migrateSavedSetRecord(stored({ atlas: { ...base, cameraIds: [], squarePx: [] } }));
    expect(!empty.ok && empty.error.code).toBe('corrupt');
    const mismatched = migrateSavedSetRecord(stored({ atlas: { ...base, cameraIds: ['c0', 'c1'], squarePx: [900] } }));
    expect(!mismatched.ok && mismatched.error.code).toBe('corrupt');
  });

  it('R49 an atlas that lists a different number of cameras than the set holds is corrupt', () => {
    const cameras = (roundTripped(sampleNewSet('set-1')) as { cameras: Record<string, unknown>[] }).cameras;
    const atlas = { sizePx: 2048, cameraIds: ['c0'], squarePx: [900], layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] };
    expect(cameras.length).toBeGreaterThan(1);
    const result = migrateSavedSetRecord(stored({ atlas }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('R49 a camera whose trim or crop rectangle is empty, outside the atlas or not numbers is corrupt', () => {
    const cameras = (roundTripped(sampleNewSet('set-1')) as { cameras: Record<string, unknown>[] }).cameras;
    const withCamera = (patch: Record<string, unknown>) => stored({ cameras: [{ ...cameras[0], ...patch }, ...cameras.slice(1)] });
    for (const bad of [{}, { x: 0, y: 0, w: 0, h: 1 }, { x: 0.5, y: 0, w: 0.9, h: 1 }, { x: -0.1, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 'wide', h: 1 }]) {
      expect(migrateSavedSetRecord(withCamera({ trimRect: bad })).ok).toBe(false);
      expect(migrateSavedSetRecord(withCamera({ cropRect: bad })).ok).toBe(false);
    }
  });

  it('TestR50_the_selection_keeps_its_aux_ids_and_required_count', () => {
    const selection = { ...sampleNewSet('set-1').selection, auxCameraIds: ['aux-0', 'aux-1', 'aux-2'], requiredAuxCount: 2 };
    const result = migrateSavedSetRecord(stored({ selection }));
    expect(result.ok && result.value.selection).toEqual(selection);
  });

  it('TestR50_a_selection_with_a_missing_or_impossible_required_count_is_corrupt_and_names_the_field', () => {
    const base = roundTripped(sampleNewSet('set-1')) as { selection: Record<string, unknown> };
    const withSelection = (patch: Record<string, unknown>) => stored({ selection: { ...base.selection, auxCameraIds: ['aux-0', 'aux-1'], ...patch } });
    for (const bad of [undefined, -1, 0.5, 3, Number.NaN, '2']) {
      const result = migrateSavedSetRecord(withSelection({ requiredAuxCount: bad }));
      expect(result.ok, String(bad)).toBe(false);
      if (!result.ok) expect(result.error.message, String(bad)).toContain('selection.requiredAuxCount');
    }
    const notAList = migrateSavedSetRecord(withSelection({ auxCameraIds: 'aux-0', requiredAuxCount: 0 }));
    expect(!notAList.ok && notAList.error.message).toContain('selection.auxCameraIds');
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

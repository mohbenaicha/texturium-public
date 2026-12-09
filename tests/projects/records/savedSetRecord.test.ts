import { describe, expect, it } from 'vitest';
import { computeReliefFit } from '../../../src/projection/engine/rig/reliefViews';
import { migrateSavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { omit, roundTripped } from '../projectFixtures';
import { CORE_IDS, sampleNewSet } from '../store/storeFixtures';

const stored = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: 5,
  projectId: 'p1',
  ...(roundTripped(sampleNewSet('set-1')) as Record<string, unknown>),
  ...overrides,
});
const atlasOf = (patch: Record<string, unknown> = {}) => ({
  canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: CORE_IDS, squarePx: CORE_IDS.map(() => 820), layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [], ...patch,
});
const baseCameras = () => (roundTripped(sampleNewSet('set-1')) as { cameras: Record<string, unknown>[] }).cameras;

describe('stored projection set records', () => {
  it('R4 a stored set reads back equal, including optional prompt and bake parts', () => {
    const raw = stored({ enhancedPrompt: 'richer', baked: { sizePx: 4096, at: '2026-10-18T11:00:00.000Z' }, status: 'needs-rebake' });
    const result = migrateSavedSetRecord(raw);
    expect(result).toEqual({ ok: true, value: raw });
  });

  it('engine R55 a set stored before the max angle existed reads without one, and a stored angle reads back, clamped to 10..90', () => {
    const plain = migrateSavedSetRecord(stored());
    expect(plain.ok && plain.value).not.toHaveProperty('maxAngleDeg');
    const kept = migrateSavedSetRecord(stored({ maxAngleDeg: 62 }));
    expect(kept.ok && kept.value.maxAngleDeg).toBe(62);
    const low = migrateSavedSetRecord(stored({ maxAngleDeg: 2 }));
    expect(low.ok && low.value.maxAngleDeg).toBe(10);
    const high = migrateSavedSetRecord(stored({ maxAngleDeg: 400 }));
    expect(high.ok && high.value.maxAngleDeg).toBe(90);
    const wrongType = migrateSavedSetRecord(stored({ maxAngleDeg: 'wide' }));
    expect(!wrongType.ok && wrongType.error.code).toBe('corrupt');
  });

  it('R4 fields we do not know are dropped, at the top and inside the parts the store checks', () => {
    const image = sampleNewSet('set-1').images[0]!;
    const raw = stored({ futureField: 1, images: [{ ...image, extra: true }] });
    const result = migrateSavedSetRecord(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).not.toHaveProperty('futureField');
      expect(result.value.images[0]).not.toHaveProperty('extra');
    }
  });

  it('R49 the atlas keeps the square side of every camera, the layout kind, the shrink share and the dropped aux views', () => {
    const atlas = atlasOf({ squarePx: [900, 700, 700, 700, 700, 700], layout: 'square', shrinkShare: 0.5, droppedAuxIds: ['aux-3'] });
    const result = migrateSavedSetRecord(stored({ atlases: [atlas] }));
    expect(result.ok && result.value.atlases[0]).toEqual(atlas);
  });

  const withUp = (up: unknown) => stored({ cameras: baseCameras().map((camera, index) => (index === 1 ? { ...camera, position: [0, 0, 5], target: [0, 0, 0], up } : camera)) });

  it('custom-cameras R12 a camera may carry an up axis of unit length across its view', () => {
    for (const up of [[0, 1, 0], [-1, 0, 0], [0.6, 0.8, 0]]) {
      const raw = withUp(up);
      expect(migrateSavedSetRecord(raw), String(up)).toEqual({ ok: true, value: raw });
    }
  });

  it('custom-cameras R12 an up axis that is not three finite numbers of unit length across the view is refused, naming the camera', () => {
    for (const up of ['up', [0, 1], [0, 1, 0, 0], [0, Number.NaN, 0], [0, 2, 0], [0, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const result = migrateSavedSetRecord(withUp(up));
      expect(result.ok, String(up)).toBe(false);
      expect(!result.ok && result.error.message, String(up)).toContain('cameras[1].up');
    }
  });

  it('R49 the shrink share is pulled back into 0..1 on load', () => {
    const result = migrateSavedSetRecord(stored({ atlases: [atlasOf({ shrinkShare: 3 })] }));
    expect(result.ok && result.value.atlases[0]!.shrinkShare).toBe(1);
  });

  it('R49 a set saved with the earlier atlas shape (tile sizes, no trim rectangles) is corrupt, not loaded', () => {
    const legacyAtlas = { canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: ['c0'], tilePx: { core: [820], aux: 400 } };
    const result = migrateSavedSetRecord(stored({ atlases: [legacyAtlas] }));
    expect(!result.ok && result.error.code).toBe('corrupt');
    const withoutTrim = baseCameras().map((camera) => omit(camera, 'trimRect'));
    const second = migrateSavedSetRecord(stored({ cameras: withoutTrim }));
    expect(!second.ok && second.error.message).toContain('trimRect');
  });

  it('R49 an atlas with no cameras, or with a different number of square sides than cameras, is corrupt', () => {
    const empty = migrateSavedSetRecord(stored({ atlases: [atlasOf({ cameraIds: [], squarePx: [] })] }));
    expect(!empty.ok && empty.error.code).toBe('corrupt');
    const mismatched = migrateSavedSetRecord(stored({ atlases: [atlasOf({ squarePx: [900] })] }));
    expect(!mismatched.ok && mismatched.error.code).toBe('corrupt');
  });

  it('R49 a camera whose trim or crop rectangle is empty, outside the atlas or not numbers is corrupt', () => {
    const cameras = baseCameras();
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
      ['images[0].blobKey', stored({ images: [{ ...sampleNewSet('s').images[0]!, blobKey: '../x.png' }] })],
      ['atlases', stored({ atlases: 'big' })],
      ['cameras', stored({ cameras: {} })],
      ['selection', omit(stored(), 'selection') as Record<string, unknown>],
      ['baked.sizePx', stored({ baked: { sizePx: 0, at: '2026-10-18T11:00:00.000Z' } })],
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

describe('stored projection set records with several images (custom R25, R26)', () => {
  const image = (index: number) => ({ blobKey: `sets/set-1/images/${index}`, sha256: `hash${index}`, width: 1024, height: 1536, mime: 'image/png' });
  const request = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
  const camera = (index: number, imageIndex: number | null): Record<string, unknown> => ({ ...baseCameras()[index]!, imageIndex });
  const cores = (imageOf: (number | null)[]): Record<string, unknown>[] => imageOf.map((imageIndex, index) => camera(index, imageIndex));
  const auxCamera = (id: string, imageIndex: number | null) => ({ ...omit(baseCameras()[0]!, 'layerIndex'), id, role: 'aux', imageIndex });
  const two = (patch: Record<string, unknown> = {}) =>
    stored({
      atlases: [atlasOf({ cameraIds: ['c0', 'c1', 'c2'], squarePx: [900, 900, 900] }), atlasOf({ canvas: { width: 1024, height: 1536 }, cameraIds: ['c3', 'c4', 'c5'], squarePx: [700, 700, 700] })],
      cameras: cores([0, 0, 0, 1, 1, 1]),
      images: [image(0), image(1)],
      sheetRequests: [request, request],
      ...patch,
    });
  // one image holding c0 to c4; c5 has no image
  const oneWithDisabled = (patch: Record<string, unknown> = {}) =>
    two({ atlases: [atlasOf({ cameraIds: CORE_IDS.slice(0, 5), squarePx: [900, 900, 900, 900, 900] })], cameras: cores([0, 0, 0, 0, 0, null]), images: [image(0)], sheetRequests: [request], ...patch });

  it('generate R53 a stored set accepts the 8K output size in a sheet request', () => {
    const raw = two({ sheetRequests: [{ ...request, resolutionKey: '8K' }, request] });
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: raw });
  });

  it('custom R25 a two-image set reads back equal: every image, request, canvas and camera image', () => {
    const raw = two();
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: raw });
  });

  it('custom R22 a camera with no image (null) is allowed and belongs to no atlas', () => {
    const result = migrateSavedSetRecord(oneWithDisabled());
    expect(result.ok && result.value.cameras.map((c) => c.imageIndex)).toEqual([0, 0, 0, 0, 0, null]);
  });

  it('custom R26 images, atlases and sheet requests of different lengths are corrupt', () => {
    expect(migrateSavedSetRecord(two({ images: [image(0)] })).ok).toBe(false);
    expect(migrateSavedSetRecord(two({ sheetRequests: [request] })).ok).toBe(false);
  });

  it('custom R26 an image index outside the images is corrupt', () => {
    const result = migrateSavedSetRecord(two({ cameras: cores([0, 0, 0, 1, 1, 5]) }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 a camera that is on an atlas other than the one its image index names is corrupt', () => {
    const result = migrateSavedSetRecord(two({ cameras: cores([1, 0, 0, 0, 1, 1]) }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 an atlas that lists a camera the set does not hold is corrupt', () => {
    const result = migrateSavedSetRecord(two({ atlases: [atlasOf({ cameraIds: ['c0', 'c1', 'ghost'], squarePx: [900, 900, 900] }), atlasOf({ cameraIds: ['c3', 'c4', 'c5'], squarePx: [700, 700, 700] })] }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 a camera listed on two atlases is corrupt', () => {
    const result = migrateSavedSetRecord(two({ atlases: [atlasOf({ cameraIds: ['c0', 'c1', 'c2'], squarePx: [900, 900, 900] }), atlasOf({ cameraIds: ['c0', 'c3', 'c4', 'c5'], squarePx: [700, 700, 700, 700] })] }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 an atlas that lists the same camera twice is corrupt', () => {
    const result = migrateSavedSetRecord(oneWithDisabled({ atlases: [atlasOf({ cameraIds: ['c0', 'c1', 'c2', 'c3', 'c3', 'c4'], squarePx: [900, 900, 900, 900, 900, 900] })] }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 two cameras with the same id are corrupt', () => {
    const cameras = cores([0, 0, 0, 1, 1, 1]);
    cameras.push(auxCamera('c5', 1) as never);
    const result = migrateSavedSetRecord(two({ cameras }));
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 a set where no camera has an image is corrupt', () => {
    const raw = two({ atlases: [atlasOf({ cameraIds: ['c0'], squarePx: [900] })], cameras: cores([null, null, null, null, null, null]), images: [image(0)], sheetRequests: [request] });
    expect(migrateSavedSetRecord(raw).ok).toBe(false);
  });

  it('custom R26 a set where only auxiliary cameras have an image (no core camera is enabled) is corrupt', () => {
    const raw = two({
      atlases: [atlasOf({ kind: 'aux', cameraIds: ['aux-0'], squarePx: [900] })],
      cameras: [...cores([null, null, null, null, null, null]), auxCamera('aux-0', 0)],
      images: [image(0)],
      sheetRequests: [request],
    });
    const result = migrateSavedSetRecord(raw);
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('custom R26 a set with auxiliary cameras after the six core cameras reads back equal', () => {
    const raw = two({
      atlases: [atlasOf({ cameraIds: ['c0', 'c1', 'c2'], squarePx: [900, 900, 900] }), atlasOf({ kind: 'aux', cameraIds: ['aux-0', 'aux-1'], squarePx: [300, 300] })],
      cameras: [...cores([0, 0, 0, null, null, null]), auxCamera('aux-0', 1), auxCamera('aux-1', 1)],
    });
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: raw });
  });

  it('custom R26 fewer than six cameras is corrupt', () => {
    const raw = two({ atlases: [atlasOf({ cameraIds: ['c0', 'c1'], squarePx: [900, 900] })], cameras: cores([0, 0, 0, 0, 0, 0]).slice(0, 2), images: [image(0)], sheetRequests: [request] });
    expect(migrateSavedSetRecord(raw).ok).toBe(false);
  });

  it('custom R26 the first six cameras must be the core cameras in layer order', () => {
    const swapped = cores([0, 0, 0, 1, 1, 1]);
    [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
    expect(migrateSavedSetRecord(two({ cameras: swapped })).ok).toBe(false);
    const wrongLayer = cores([0, 0, 0, 1, 1, 1]);
    wrongLayer[2] = { ...wrongLayer[2]!, layerIndex: 4 };
    expect(migrateSavedSetRecord(two({ cameras: wrongLayer })).ok).toBe(false);
    const noLayer = cores([0, 0, 0, 1, 1, 1]);
    noLayer[2] = omit(noLayer[2]!, 'layerIndex') as never;
    expect(migrateSavedSetRecord(two({ cameras: noLayer })).ok).toBe(false);
  });

  it('custom R26 an auxiliary camera among the first six, or a core camera after them, is corrupt', () => {
    const auxFirst = cores([0, 0, 0, 1, 1, 1]);
    auxFirst[5] = auxCamera('c5', 1) as never;
    expect(migrateSavedSetRecord(two({ cameras: auxFirst })).ok).toBe(false);
    const coreLast = [...cores([0, 0, 0, 1, 1, 1]), { ...camera(0, 1), id: 'c6' }];
    expect(migrateSavedSetRecord(two({ cameras: coreLast })).ok).toBe(false);
  });

  it('custom R26 layer values that are not six numbers are corrupt in a set of several images too', () => {
    expect(migrateSavedSetRecord(two({ layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5] } })).ok).toBe(false);
    expect(migrateSavedSetRecord(two({ layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] } })).ok).toBe(false);
  });

  it('custom R26 a sheet request needs a provider, a model and a resolution key', () => {
    expect(migrateSavedSetRecord(two({ sheetRequests: [request, { ...request, provider: 'nobody' }] })).ok).toBe(false);
    expect(migrateSavedSetRecord(two({ sheetRequests: [request, omit(request, 'modelId')] })).ok).toBe(false);
  });
});

describe('bas-relief cameras in a stored set (bas-relief R11)', () => {
  // the sample frustum is symmetric with near 0.1 and far 10, so w(far) = 1 - k * (10 - planeDistance)
  const relief = { planeDistance: 2, shrinkPerUnit: 0.05 };
  const withFirstCamera = (patch: Record<string, unknown>) => {
    const cameras = baseCameras();
    return stored({ cameras: [{ ...cameras[0], ...patch }, ...cameras.slice(1)] });
  };

  it('TestR11_a_set_with_a_relief_camera_reads_back_equal_under_the_current_version', () => {
    const raw = withFirstCamera({ relief });
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: { ...raw, schemaVersion: 5 } });
  });

  it('TestR11_a_version_3_set_is_upgraded_with_its_cameras_unchanged', () => {
    const result = migrateSavedSetRecord(stored({ schemaVersion: 3 }));
    expect(result.ok && result.value.schemaVersion).toBe(5);
    expect(result.ok && result.value.cameras).toEqual(baseCameras());
  });

  it('TestR11_a_lateral_scale_of_exactly_a_quarter_at_far_is_accepted_and_less_is_refused', () => {
    // far 10, plane 2: w(far) = 1 - 8k
    expect(migrateSavedSetRecord(withFirstCamera({ relief: { planeDistance: 2, shrinkPerUnit: 0.09375 } })).ok).toBe(true);
    expect(migrateSavedSetRecord(withFirstCamera({ relief: { planeDistance: 2, shrinkPerUnit: 0.0938 } })).ok).toBe(false);
  });

  it('TestR11_a_relief_that_is_not_two_finite_numbers_with_a_positive_shrink_is_corrupt_and_names_the_camera', () => {
    const bad: unknown[] = [
      null,
      'deep',
      {},
      { planeDistance: 2 },
      { shrinkPerUnit: 0.05 },
      { planeDistance: Number.NaN, shrinkPerUnit: 0.05 },
      { planeDistance: Number.POSITIVE_INFINITY, shrinkPerUnit: 0.05 },
      { planeDistance: 2, shrinkPerUnit: 0 },
      { planeDistance: 2, shrinkPerUnit: -0.05 },
      { planeDistance: 2, shrinkPerUnit: '0.05' },
    ];
    for (const value of bad) {
      const result = migrateSavedSetRecord(withFirstCamera({ relief: value }));
      expect(!result.ok && result.error.message, JSON.stringify(value)).toContain('cameras[0].relief');
    }
  });

  it('TestR11_a_relief_camera_needs_a_symmetric_frustum', () => {
    const frustum = baseCameras()[0]!['frustum'] as Record<string, number>;
    for (const patch of [{ left: -0.5 }, { top: 2 }, { left: 1, right: -1 }, { bottom: 1, top: -1 }, { far: 'deep' }]) {
      const result = migrateSavedSetRecord(withFirstCamera({ relief, frustum: { ...frustum, ...patch } }));
      expect(!result.ok && result.error.code, JSON.stringify(patch)).toBe('corrupt');
    }
    expect(migrateSavedSetRecord(withFirstCamera({ relief, frustum: undefined })).ok).toBe(false);
  });

  it('TestR11_the_fit_the_app_makes_at_the_smallest_depth_multiple_reads_back_despite_rounding', () => {
    // far - near is 1.04 * 1.6, so w(far) is exactly a quarter on paper and 0.2499999999999999 in floats
    const fit = computeReliefFit({ near: 2.2, far: 3.8 }, 1, 4 / 3);
    expect(1 - fit.shrinkPerUnit * (fit.far - fit.planeDistance)).toBeLessThan(0.25);
    const frustum = { left: -1, right: 1, bottom: -1, top: 1, near: fit.near, far: fit.far };
    const result = migrateSavedSetRecord(withFirstCamera({ frustum, relief: { planeDistance: fit.planeDistance, shrinkPerUnit: fit.shrinkPerUnit } }));
    expect(result.ok).toBe(true);
  });

  it('TestR11_a_relief_camera_needs_one_half_size_for_both_axes', () => {
    const frustum = baseCameras()[0]!['frustum'] as Record<string, number>;
    const result = migrateSavedSetRecord(withFirstCamera({ relief, frustum: { ...frustum, left: -1, right: 1, bottom: -2, top: 2 } }));
    expect(!result.ok && result.error.message).toContain('cameras[0].relief');
  });

  it('TestR11_a_set_of_a_newer_version_is_refused_as_too_new', () => {
    const result = migrateSavedSetRecord(stored({ schemaVersion: 6 }));
    expect(!result.ok && result.error.code).toBe('schema-too-new');
  });
});

describe('the blend rule of a stored set (engine R69)', () => {
  it('engine R69 a level set reads back with its rule', () => {
    const raw = stored({ blendRule: 'level' });
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: { ...raw, schemaVersion: 5 } });
  });

  it('engine R69 a version 4 set becomes version 5 with no rule', () => {
    const result = migrateSavedSetRecord(stored({ schemaVersion: 4 }));
    expect(result.ok && result.value.schemaVersion).toBe(5);
    expect(result.ok && result.value).not.toHaveProperty('blendRule');
  });

  it('engine R69 any other rule is corrupt', () => {
    const result = migrateSavedSetRecord(stored({ blendRule: 'sum' }));
    expect(!result.ok && result.error.message).toContain('blendRule');
  });
});

describe('a version 1 set migrates to version 2 (custom R26)', () => {
  const v1 = () => {
    const current = roundTripped(sampleNewSet('set-1')) as Record<string, unknown>;
    return {
      ...omit(omit(omit(omit(current, 'atlases'), 'images'), 'sheetRequests'), 'cameras'),
      schemaVersion: 1,
      projectId: 'p1',
      atlas: { sizePx: 2048, cameraIds: CORE_IDS, squarePx: CORE_IDS.map(() => 820), layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [] },
      cameras: baseCameras().map((camera) => omit(camera, 'imageIndex')),
      returnedImage: { blobKey: 'sets/set-1/returned.png', sha256: 'abc123', width: 1024, height: 1024, mime: 'image/png' },
    } as Record<string, unknown>;
  };

  it('custom R26 reads as a one-image set: the returned image is image 0 and keeps its file, every camera is on image 0', () => {
    const result = migrateSavedSetRecord(v1());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.schemaVersion).toBe(5);
    expect(result.value.images).toEqual([{ blobKey: 'sets/set-1/returned.png', sha256: 'abc123', width: 1024, height: 1024, mime: 'image/png' }]);
    expect(result.value.atlases).toHaveLength(1);
    expect(result.value.atlases[0]).toMatchObject({ canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: CORE_IDS, squarePx: CORE_IDS.map(() => 820) });
    expect(result.value.cameras.map((camera) => camera.imageIndex)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(result.value.sheetRequests).toEqual([{ provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '1K', quality: null }]);
  });

  it('custom R26 the migrated set has no version 1 fields left', () => {
    const result = migrateSavedSetRecord(v1());
    expect(result.ok && result.value).not.toHaveProperty('atlas');
    expect(result.ok && result.value).not.toHaveProperty('returnedImage');
    expect(result.ok && result.value.atlases[0]).not.toHaveProperty('sizePx');
  });

  it('custom R26 migrating the migrated record again gives the same record', () => {
    const first = migrateSavedSetRecord(v1());
    expect(first.ok).toBe(true);
    if (first.ok) expect(migrateSavedSetRecord(first.value)).toEqual(first);
  });

  it('custom R26 a version 1 set with a broken field is still corrupt', () => {
    expect(migrateSavedSetRecord({ ...v1(), atlas: 'big' }).ok).toBe(false);
  });
});

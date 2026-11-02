import { describe, expect, it } from 'vitest';
import { buildCustomSetRecord } from '../../../src/app/generate/buildCustomSetRecord';
import type { RunMeasurements, SheetJob, SheetProgress } from '../../../src/app/generate/customTypes';
import type { CameraRecord, CapturedSheet, RigCameraRecord, SelectionResult } from '../../../src/projection/engine';

const settingsOf = (modelId: string) => ({ provider: 'openai' as const, modelId, resolutionKey: '1K' as const, quality: 'low' as string | null });
const rig = (id: string) => ({ id, name: id }) as unknown as RigCameraRecord;
const AUX_IDS = ['aux-0', 'aux-1', 'aux-2'];
const measurements: RunMeasurements = {
  selection: {
    selection: { options: {}, auxCameraIds: AUX_IDS, requiredAuxCount: 2, baseCoveragePct: 80, finalCoveragePct: 95 },
    cameras: [...[0, 1, 2, 3, 4, 5].map((i) => rig(`core-${i}`)), ...AUX_IDS.map(rig)],
  } as unknown as SelectionResult,
  trims: [0, 1, 2, 3, 4, 5].map((i) => ({ x: 0.1 * i, y: 0.1, w: 0.5, h: 0.6 })),
};

function captured(ids: string[], index: number, kind: 'core' | 'aux' = 'core'): CapturedSheet {
  return {
    png: new Blob(['p']),
    canvas: { width: 1536, height: 1024 },
    renderCanvas: { width: 1024, height: 683 },
    kind,
    squarePx: ids.map(() => 500),
    cameras: ids.map((id, position) => ({ ...rig(id), cropRect: { x: position * 0.5, y: 0, w: 0.5, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: index }) as unknown as CameraRecord),
  };
}
const jobOf = (index: number, cameras: number[], modelId: string, kind: 'core' | 'aux' = 'core'): SheetJob => ({ index, kind, settings: settingsOf(modelId), cameras, fit: {} as SheetJob['fit'], trims: [], expectedAspect: 1.5 });
const imageOf = (index: number) => ({ blob: new Blob([`image-${index}`]), mimeType: 'image/png', record: { sha256: `sha-${index}`, width: 1500 + index, height: 1000, mime: 'image/png' } });
const done = (ids: string[], index: number, kind: 'core' | 'aux' = 'core'): SheetProgress => ({ captured: captured(ids, index, kind), image: imageOf(index) });

const jobs = [jobOf(0, [0], 'lead-model'), jobOf(1, [1, 2], 'second-model'), jobOf(2, [], 'aux-model', 'aux')];
const base = { setId: 'set-1', createdAt: '2026-11-02T00:00:00.000Z', prompt: 'steel', enhancedPrompt: 'rusty steel', layerValues: { v: [1, 1, 1, 1, 1, 1] } as never, measurements };
const allDone = (): SheetProgress[] => [done(['core-0'], 0), done(['core-1', 'core-2'], 1), done(AUX_IDS, 2, 'aux')];

describe('buildCustomSetRecord', () => {
  it('custom R25 one image, atlas and request per sheet, in sheet order, with files named by index', () => {
    const set = buildCustomSetRecord({ ...base, jobs, progress: allDone() });
    expect(set.images.map((image) => image.blobKey)).toEqual(['sets/set-1/images/0', 'sets/set-1/images/1', 'sets/set-1/images/2']);
    expect(set.images.map((image) => image.sha256)).toEqual(['sha-0', 'sha-1', 'sha-2']);
    expect(set.atlases.map((atlas) => [atlas.kind, atlas.cameraIds])).toEqual([['core', ['core-0']], ['core', ['core-1', 'core-2']], ['aux', AUX_IDS]]);
    expect(set.atlases[0]).toMatchObject({ canvas: { width: 1024, height: 683 }, layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [], squarePx: [500] });
    expect(set.sheetRequests.map((request) => request.modelId)).toEqual(['lead-model', 'second-model', 'aux-model']);
    expect(set.provider).toBe('openai');
    expect(set.modelId).toBe('lead-model');
  });

  it('custom R21 every camera names the image holding its tile; the six core cameras come first, then the aux views', () => {
    const set = buildCustomSetRecord({ ...base, jobs, progress: allDone() });
    expect(set.cameras.map((camera) => camera.id)).toEqual(['core-0', 'core-1', 'core-2', 'core-3', 'core-4', 'core-5', ...AUX_IDS]);
    expect(set.cameras.map((camera) => camera.imageIndex)).toEqual([0, 1, 1, null, null, null, 2, 2, 2]);
  });

  it('custom R22 an unassigned core camera keeps its rig, its measured trim and a valid whole-image crop', () => {
    const set = buildCustomSetRecord({ ...base, jobs, progress: allDone() });
    const bottom = set.cameras[5]!;
    expect(bottom).toMatchObject({ id: 'core-5', imageIndex: null, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: measurements.trims[5] });
  });

  it('custom R29 a failed sheet is left out: its cameras become unassigned and the later images move up', () => {
    const progress = allDone();
    delete progress[1]!.image;
    const set = buildCustomSetRecord({ ...base, jobs, progress });
    expect(set.images.map((image) => image.sha256)).toEqual(['sha-0', 'sha-2']);
    expect(set.atlases).toHaveLength(2);
    expect(set.sheetRequests.map((request) => request.modelId)).toEqual(['lead-model', 'aux-model']);
    expect(set.cameras.map((camera) => camera.imageIndex)).toEqual([0, null, null, null, null, null, 1, 1, 1]);
    expect(set.images[1]!.blobKey).toBe('sets/set-1/images/1');
  });

  it('custom R29 / R23 a failed aux sheet leaves a set with no aux views and a selection that says so', () => {
    const progress = allDone();
    delete progress[2]!.image;
    const set = buildCustomSetRecord({ ...base, jobs, progress });
    expect(set.cameras).toHaveLength(6);
    expect(set.selection.auxCameraIds).toEqual([]);
    expect(set.selection.requiredAuxCount).toBe(0);
    expect(set.atlases.map((atlas) => atlas.kind)).toEqual(['core', 'core']);
  });

  it('custom R20 the set is ready and carries the prompts, time and layer values it was given', () => {
    const set = buildCustomSetRecord({ ...base, jobs, progress: allDone() });
    expect(set).toMatchObject({ id: 'set-1', createdAt: '2026-11-02T00:00:00.000Z', prompt: 'steel', enhancedPrompt: 'rusty steel', status: 'ready', layerValues: base.layerValues });
  });
});

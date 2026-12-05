import { describe, expect, it, vi } from 'vitest';
import type { RunMeasurements } from '../../../src/app/generate/customTypes';
import { captureSetupPreview, describeSheetPreviews } from '../../../src/app/generate/setupPreview';
import type { CustomPlanRecord, SheetSettings } from '../../../src/generation';
import { fitAuxGrid, fitSheet } from '../../../src/projection/engine';
import type { LoadedModel, RigCameraRecord, SelectionResult } from '../../../src/projection/engine';

const settings: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const CANVASES = [
  { width: 1024, height: 1024 },
  { width: 1536, height: 1024 },
  { width: 1024, height: 1536 },
];
const camera = (id: string): RigCameraRecord => ({ id, role: id.startsWith('core') ? 'core' : 'aux', name: id }) as unknown as RigCameraRecord;
const TALL = { x: 0.3, y: 0.05, w: 0.4, h: 0.9 };

function selectionOf(auxCount: number): SelectionResult {
  return {
    selection: { auxCameraIds: Array.from({ length: auxCount }, (_, i) => `aux-${i}`) },
    cameras: [...Array.from({ length: 6 }, (_, i) => camera(`core-${i}`)), ...Array.from({ length: auxCount }, (_, i) => camera(`aux-${i}`))],
  } as unknown as SelectionResult;
}

const hooks = { signal: new AbortController().signal, onProgress: () => undefined };
const look = () => ({}) as never;

function fakeEngine(overrides: { snapshots?: unknown } = {}) {
  const png = (name: string) => new Blob([name]);
  return {
    chooseCameras: vi.fn(() => ({ ok: true as const, value: selectionOf(12) })),
    measureTrimRects: vi.fn(() => ({ ok: true as const, value: Array.from({ length: 6 }, () => TALL) })),
    captureSnapshots: vi.fn(async (...args: unknown[]) => overrides.snapshots ?? { ok: true as const, value: (args[2] as RigCameraRecord[]).map((c) => ({ cameraId: c.id, png: png(c.id) })) }),
  };
}

const deps = (engine = fakeEngine()) => ({ renderer: {} as never, model: { geometry: {} } as unknown as LoadedModel, engine: engine as never, snapshotLook: look });

describe('captureSetupPreview (custom R3)', () => {
  it('custom R3 takes one snapshot per core camera, in core order, without the aux views', async () => {
    const engine = fakeEngine();
    const result = await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false }, hooks);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.snapshots).toHaveLength(6);
    expect(await result.value.snapshots[0]!.text()).toBe('core-0');
    expect(await result.value.snapshots[5]!.text()).toBe('core-5');
    expect((engine.captureSnapshots.mock.calls[0]![2] as RigCameraRecord[]).map((c) => c.id)).toEqual(['core-0', 'core-1', 'core-2', 'core-3', 'core-4', 'core-5']);
  });

  it('custom R3 draws them with the render and the tile border the run would use', async () => {
    const engine = fakeEngine();
    await captureSetupPreview(deps(engine), { atlasRender: 'wireframe', tileBorder: true }, hooks);
    expect(engine.captureSnapshots.mock.calls[0]![5]).toEqual({ style: { kind: 'wireframe' }, tileBorder: true, viewMarks: false }); // snapshot-orientation R6: no marks on thumbnails
  });

  it('custom R3 returns the measurements the sheet canvases are worked out from', async () => {
    const result = await captureSetupPreview(deps(), { atlasRender: 'grey', tileBorder: false }, hooks);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.measured.trims).toHaveLength(6);
    expect(result.value.measured.selection.selection.auxCameraIds).toHaveLength(12);
  });

  it('custom R3 a failed camera choice is returned as a run error, and no snapshot is taken', async () => {
    const engine = fakeEngine();
    engine.chooseCameras.mockReturnValue({ ok: false, error: { code: 'internal', message: 'No cameras.' } } as never);
    const result = await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false }, hooks);
    expect(result.ok).toBe(false);
    expect(engine.captureSnapshots).not.toHaveBeenCalled();
  });

  it('custom R3 a failed snapshot pass is returned as a run error', async () => {
    const result = await captureSetupPreview(deps(fakeEngine({ snapshots: { ok: false, error: { code: 'internal', message: 'Out of memory.' } } })), { atlasRender: 'grey', tileBorder: false }, hooks);
    expect(result.ok).toBe(false);
  });

  it('custom R3 the snapshots are taken at 512 px; the overlay trims them when it draws them', async () => {
    const engine = fakeEngine();
    await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false }, hooks);
    expect(engine.captureSnapshots.mock.calls[0]![3]).toBe(512);
  });
});

describe('describeSheetPreviews (custom R5)', () => {
  const measured: RunMeasurements = { selection: selectionOf(12), trims: Array.from({ length: 6 }, () => TALL) };
  const planDeps = { engine: { fitSheet, fitAuxGrid }, listCanvases: () => CANVASES };
  const plan = (cameras: number[][], aux: boolean): CustomPlanRecord => ({ sheets: cameras.map((c) => ({ cameras: c, settings })), aux: aux ? { settings } : null });

  it('custom R5 gives each sheet the aspect of its canvas and the aux sheet last', () => {
    const previews = describeSheetPreviews(plan([[0], [1, 2, 3]], true), measured, planDeps);
    expect(previews).toHaveLength(3);
    expect(previews[0]!.aspect).toBeCloseTo(1024 / 1536);
    for (const preview of previews) expect(preview).not.toBeNull();
  });

  it('custom R5 a preview has one tile per camera, in the sheet\'s order, at the fractions the engine\'s fit gives', () => {
    const previews = describeSheetPreviews(plan([[3, 1]], false), measured, planDeps);
    const fit = fitSheet([TALL, TALL], CANVASES, 1024)!;
    expect(previews[0]!.tiles.map((tile) => tile.camera)).toEqual([3, 1]);
    previews[0]!.tiles.forEach((tile, index) => {
      const crop = fit.tiles[index]!.cropRect;
      expect([tile.x, tile.y, tile.w, tile.h]).toEqual([crop.x, crop.y, crop.w, crop.h]);
    });
  });

  it('custom R5 tiles stay inside the canvas and do not overlap', () => {
    const [preview] = describeSheetPreviews(plan([[0, 1, 2, 3, 4, 5]], false), measured, planDeps);
    for (const tile of preview!.tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.x + tile.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(tile.y + tile.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    const [first, ...rest] = preview!.tiles;
    for (const other of rest) expect(first!.x + first!.w <= other.x + 1e-9 || other.x + other.w <= first!.x + 1e-9 || first!.y + first!.h <= other.y + 1e-9 || other.y + other.h <= first!.y + 1e-9).toBe(true);
  });

  it('custom R5 the aux sheet\'s preview has a tile with no camera for every chosen aux view', () => {
    const previews = describeSheetPreviews(plan([[0]], true), measured, planDeps);
    expect(previews[1]!.tiles).toHaveLength(12);
    expect(previews[1]!.tiles.every((tile) => tile.camera === null)).toBe(true);
  });

  it('custom-cameras R27 the auxiliary sheet has no layout while no auxiliary view is chosen', () => {
    const previews = describeSheetPreviews(plan([[0]], true), { ...measured, selection: selectionOf(0) }, planDeps);
    expect(previews[0]).not.toBeNull();
    expect(previews[1]).toBeNull();
  });

  it('custom R5 a sheet with no camera has no preview yet, the others keep theirs', () => {
    const previews = describeSheetPreviews(plan([[0], []], false), measured, planDeps);
    expect(previews[0]).not.toBeNull();
    expect(previews[1]).toBeNull();
  });

  it('custom R5 a sheet whose model offers no size has no preview, the others keep theirs', () => {
    const noSize = { ...planDeps, listCanvases: (sheet: SheetSettings) => (sheet.modelId === 'none' ? [] : CANVASES) };
    const mixed: CustomPlanRecord = { sheets: [{ cameras: [0], settings }, { cameras: [1], settings: { ...settings, modelId: 'none' } }], aux: null };
    const previews = describeSheetPreviews(mixed, measured, noSize);
    expect(previews[0]).not.toBeNull();
    expect(previews[1]).toBeNull();
  });
});


describe('captureSetupPreview of user cameras', () => {
  const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };

  it('custom-cameras R19 R20 chooses the cameras as core views and takes one snapshot and trim per user camera', async () => {
    const engine = fakeEngine();
    const result = await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false, coreViews: [camera, camera], withAux: true }, hooks);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.snapshots).toHaveLength(2);
    expect((engine.chooseCameras.mock.calls[0] as unknown[])[2]).toMatchObject({ coreViews: [camera, camera], minAux: 10, maxAux: 20 });
    expect(((engine.measureTrimRects.mock.calls[0] as unknown[])[2] as RigCameraRecord[]).map((c) => c.id)).toEqual(['core-0', 'core-1']);
  });

  it('custom-cameras R26 R27 with the auxiliary cameras off it asks for no auxiliary view', async () => {
    const engine = fakeEngine();
    await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false, coreViews: [camera] }, hooks);
    expect((engine.chooseCameras.mock.calls[0] as unknown[])[2]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0 });
  });

  it('custom-cameras R27 with the auxiliary cameras on it asks for 10 to 20', async () => {
    const engine = fakeEngine();
    await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false, withAux: true }, hooks);
    expect((engine.chooseCameras.mock.calls[0] as unknown[])[2]).toMatchObject({ stopRule: 'hunyuan', minAux: 10, maxAux: 20 });
  });

  it('custom-cameras R20 without user cameras it passes none', async () => {
    const engine = fakeEngine();
    await captureSetupPreview(deps(engine), { atlasRender: 'grey', tileBorder: false }, hooks);
    expect((engine.chooseCameras.mock.calls[0] as unknown[])[2]).not.toHaveProperty('coreViews');
  });
});

describe('captureSetupPreview with the albedo of a mask run (mask-generation R23)', () => {
  it('mask-generation R23 draws the snapshots like a mask sheet: unlit albedo on 0x808080, no tile border, whatever render and border the panel has', async () => {
    const engine = fakeEngine();
    const albedo = { width: 8, height: 8 } as unknown as ImageBitmap;
    await captureSetupPreview(deps(engine), { atlasRender: 'wireframe', tileBorder: true, albedo }, hooks);
    expect(engine.captureSnapshots.mock.calls[0]![5]).toEqual({ style: { kind: 'albedo', image: albedo }, background: 0x808080, tileBorder: false });
  });
});

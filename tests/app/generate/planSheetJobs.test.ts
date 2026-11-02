import { describe, expect, it } from 'vitest';
import { planSheetJobs, planSnapshotSide } from '../../../src/app/generate/planSheetJobs';
import type { RunMeasurements } from '../../../src/app/generate/customTypes';
import type { CustomPlanRecord, SheetSettings } from '../../../src/generation';
import { fitAuxGrid, fitSheet } from '../../../src/projection/engine';
import type { RigCameraRecord, SelectionResult } from '../../../src/projection/engine';

const settings: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const CANVASES = [
  { width: 1024, height: 1024 },
  { width: 1536, height: 1024 },
  { width: 1024, height: 1536 },
];
const LARGE_CANVASES = [
  { width: 2048, height: 2048 },
  { width: 3072, height: 2048 },
  { width: 2048, height: 3072 },
];
const deps = { engine: { fitSheet, fitAuxGrid }, listCanvases: () => CANVASES };
const largeDeps = { engine: { fitSheet, fitAuxGrid }, listCanvases: () => LARGE_CANVASES };

const camera = (id: string): RigCameraRecord => ({ id, role: id.startsWith('core') ? 'core' : 'aux', name: id } as unknown as RigCameraRecord);
function measurements(auxCount: number, tall = true): RunMeasurements {
  const trim = tall ? { x: 0.3, y: 0.05, w: 0.4, h: 0.9 } : { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  return {
    selection: {
      selection: { auxCameraIds: Array.from({ length: auxCount }, (_, i) => `aux-${i}`) },
      cameras: [...Array.from({ length: 6 }, (_, i) => camera(`core-${i}`)), ...Array.from({ length: auxCount }, (_, i) => camera(`aux-${i}`))],
    } as unknown as SelectionResult,
    trims: Array.from({ length: 6 }, () => trim),
  };
}
const plan = (cameras: number[][], aux: boolean): CustomPlanRecord => ({ sheets: cameras.map((c) => ({ cameras: c, settings })), aux: aux ? { settings } : null });

describe('planSnapshotSide (custom R12)', () => {
  it('custom R12 more than 3 perspectives gets 2048, otherwise 1024, never 4096', () => {
    expect([1, 2, 3].map(planSnapshotSide)).toEqual([1024, 1024, 1024]);
    expect([4, 6, 16, 26].map(planSnapshotSide)).toEqual([2048, 2048, 2048, 2048]);
  });
});

describe('planSheetJobs', () => {
  it('custom R9 one tall camera alone gets a portrait canvas and the sheet expects that aspect', () => {
    const result = planSheetJobs(plan([[0]], false), measurements(0), deps);
    if (!result.ok) throw new Error(result.error.message);
    const [job] = result.value;
    expect(job!.fit.canvas).toEqual({ width: 1024, height: 1536 });
    expect(job!.expectedAspect).toBeCloseTo(1024 / 1536);
    expect(job!.fit.renderCanvas.width / job!.fit.renderCanvas.height).toBeCloseTo(1024 / 1536, 2);
  });

  it('custom R12 snapshots of a sheet with up to 3 perspectives are 1024 on the long side, with more than 3 they are 2048', () => {
    const result = planSheetJobs(plan([[0, 1, 2], [3, 4, 5]], false), measurements(0), deps);
    if (!result.ok) throw new Error(result.error.message);
    expect(Math.max(result.value[0]!.fit.renderCanvas.width, result.value[0]!.fit.renderCanvas.height)).toBe(1024);
    const wide = planSheetJobs(plan([[0, 1, 2, 3, 4, 5]], false), measurements(0), largeDeps);
    if (!wide.ok) throw new Error(wide.error.message);
    expect(Math.max(wide.value[0]!.fit.renderCanvas.width, wide.value[0]!.fit.renderCanvas.height)).toBe(2048);
  });

  it('custom R12 the snapshot is never larger than the canvas the model returns, even for more than 3 perspectives', () => {
    const wide = planSheetJobs(plan([[0, 1, 2, 3, 4, 5]], false), measurements(0), deps);
    if (!wide.ok) throw new Error(wide.error.message);
    const { renderCanvas, canvas } = wide.value[0]!.fit;
    expect(renderCanvas.width).toBeLessThanOrEqual(canvas.width);
    expect(renderCanvas.height).toBeLessThanOrEqual(canvas.height);
  });

  it('custom R10 the aux sheet comes last, holds the aux views and counts each as a perspective', () => {
    const result = planSheetJobs(plan([[0], [1, 2]], true), measurements(12), largeDeps);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.map((job) => [job.index, job.kind, job.cameras])).toEqual([[0, 'core', [0]], [1, 'core', [1, 2]], [2, 'aux', []]]);
    const aux = result.value[2]!;
    expect(aux.fit.tiles).toHaveLength(12);
    expect(Math.max(aux.fit.renderCanvas.width, aux.fit.renderCanvas.height)).toBe(2048);
    expect(aux.trims).toEqual([]);
  });

  describe('the aux canvas of a model that takes any size under a pixel budget (custom R10)', () => {
    // A budget model: the canvas of the asked aspect with about one megapixel, sides multiples of 16.
    const budgetCanvas = (aspect: number) => {
      const height = Math.round(Math.sqrt((1024 * 1024) / aspect) / 16) * 16;
      return { width: Math.round((aspect * height) / 16) * 16, height };
    };
    const squareOnly = { engine: { fitSheet, fitAuxGrid }, listCanvases: () => [{ width: 1024, height: 1024 }] };
    const budget = { engine: { fitSheet, fitAuxGrid }, listCanvases: (_settings: SheetSettings, aspect = 1) => [budgetCanvas(aspect)] };

    it('custom R10 a wide or tall canvas is chosen when the grid fits it with larger tiles than a square one would give', () => {
      for (const count of [10, 12, 14]) {
        const square = planSheetJobs(plan([[0]], true), measurements(count), squareOnly);
        const wide = planSheetJobs(plan([[0]], true), measurements(count), budget);
        if (!square.ok || !wide.ok) throw new Error('no fit');
        const tileOf = (jobs: typeof square.value) => jobs[1]!.fit.tiles[0]!.content.w;
        expect(wide.value[1]!.fit.canvas.width).not.toBe(wide.value[1]!.fit.canvas.height);
        expect(tileOf(wide.value)).toBeGreaterThan(tileOf(square.value));
        expect(wide.value[1]!.fit.tiles).toHaveLength(count);
      }
    });

    it('custom R10 the canvases tried follow the aspect of every grid, tall ones and wide ones', () => {
      const asked: number[] = [];
      planSheetJobs(plan([[0]], true), measurements(12), { ...budget, listCanvases: (_settings, aspect = 1) => { asked.push(aspect); return [budgetCanvas(aspect)]; } });
      expect(asked.some((aspect) => Math.abs(aspect - 3 / 4) < 1e-9)).toBe(true); // 3 columns, 4 rows
      expect(asked.some((aspect) => Math.abs(aspect - 4 / 3) < 1e-9)).toBe(true); // 4 columns, 3 rows
    });

    it('custom R10 a model that offers only tall canvases, or only wide ones, still gets its aux sheet', () => {
      const auxPlan: CustomPlanRecord = { sheets: [{ cameras: [0], settings }], aux: { settings: { ...settings, modelId: 'aux-model' } } };
      const onlyFor = (keep: (aspect: number) => boolean) => ({ ...budget, listCanvases: (sheet: SheetSettings, aspect = 1) => (sheet.modelId !== 'aux-model' || keep(aspect) ? [budgetCanvas(aspect)] : []) });
      const tallOnly = planSheetJobs(auxPlan, measurements(12), onlyFor((aspect) => aspect < 1));
      const wideOnly = planSheetJobs(auxPlan, measurements(12), onlyFor((aspect) => aspect > 1));
      if (!tallOnly.ok || !wideOnly.ok) throw new Error('no fit');
      expect(tallOnly.value[1]!.fit.canvas.height).toBeGreaterThan(tallOnly.value[1]!.fit.canvas.width);
      expect(wideOnly.value[1]!.fit.canvas.width).toBeGreaterThan(wideOnly.value[1]!.fit.canvas.height);
    });

    it('custom R10 a list model (fixed canvases) still gets one of its own canvases, however many times it is asked', () => {
      const result = planSheetJobs(plan([[0]], true), measurements(12), deps);
      if (!result.ok) throw new Error('no fit');
      expect(CANVASES).toContainEqual(result.value[1]!.fit.canvas);
    });
  });

  describe('the graphics card\'s texture limit (custom R12)', () => {
    it('custom R12 the snapshot long side is capped at the maximum texture size instead of failing at capture', () => {
      const unlimited = planSheetJobs(plan([[0, 1, 2, 3, 4, 5]], false), measurements(0), largeDeps);
      const limited = planSheetJobs(plan([[0, 1, 2, 3, 4, 5]], false), measurements(0), { ...largeDeps, maxRenderPx: 1024 });
      if (!unlimited.ok || !limited.ok) throw new Error('no fit');
      expect(Math.max(unlimited.value[0]!.fit.renderCanvas.width, unlimited.value[0]!.fit.renderCanvas.height)).toBe(2048);
      expect(Math.max(limited.value[0]!.fit.renderCanvas.width, limited.value[0]!.fit.renderCanvas.height)).toBe(1024);
      expect(limited.value[0]!.fit.canvas).toEqual(unlimited.value[0]!.fit.canvas);
    });

    it('custom R12 the cap applies to the aux sheet too', () => {
      const limited = planSheetJobs(plan([[0]], true), measurements(12), { ...largeDeps, maxRenderPx: 1024 });
      if (!limited.ok) throw new Error('no fit');
      expect(Math.max(limited.value[1]!.fit.renderCanvas.width, limited.value[1]!.fit.renderCanvas.height)).toBe(1024);
    });
  });

  it('custom R11 the trims of a sheet follow the order of its cameras', () => {
    const base = measurements(0);
    const trims = base.trims.map((trim, index) => ({ ...trim, w: 0.2 + index * 0.1 }));
    const result = planSheetJobs(plan([[4, 1]], false), { ...base, trims }, deps);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value[0]!.trims.map((trim) => trim.w)).toEqual([trims[4]!.w, trims[1]!.w]);
  });

  it('custom R12 a model with no canvas for the sheet is refused naming the image', () => {
    const result = planSheetJobs(plan([[0], [1]], false), measurements(0), { ...deps, listCanvases: () => [] });
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', retryable: false } });
    if (!result.ok) expect(result.error.message).toContain('Image 1');
  });

  it('custom R10 an aux sheet needs aux views to be chosen', () => {
    const result = planSheetJobs(plan([[0]], true), measurements(0), deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine' } });
  });
});

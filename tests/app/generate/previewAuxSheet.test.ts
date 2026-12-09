import { describe, expect, it, vi } from 'vitest';
import { previewAuxSheet } from '../../../src/app/generate/previewAuxSheet';
import type { CustomPlanRecord, SheetSettings } from '../../../src/generation';
import { fitAuxGrid, fitSheet } from '../../../src/projection/engine';
import type { LoadedModel, RigCameraRecord, SelectionResult } from '../../../src/projection/engine';

const settings: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const CANVASES = [{ width: 1024, height: 1024 }, { width: 1536, height: 1024 }, { width: 1024, height: 1536 }];
const TALL = { x: 0.3, y: 0.05, w: 0.4, h: 0.9 };
const camera = (id: string): RigCameraRecord => ({ id, role: id.startsWith('core') ? 'core' : 'aux', name: id }) as unknown as RigCameraRecord;
const selectionOf = (auxCount: number): SelectionResult => ({
  selection: { auxCameraIds: Array.from({ length: auxCount }, (_, i) => `aux-${i}`) },
  cameras: [...Array.from({ length: 6 }, (_, i) => camera(`core-${i}`)), ...Array.from({ length: auxCount }, (_, i) => camera(`aux-${i}`))],
}) as unknown as SelectionResult;
const planOf = (cameras: number[][], withAux = true): CustomPlanRecord => ({ sheets: cameras.map((list) => ({ cameras: list, settings })), aux: withAux ? { settings } : null });
const hooks = { signal: new AbortController().signal, onProgress: () => undefined };

function makeDeps(patch: { canvases?: typeof CANVASES; captured?: unknown; auxCount?: number } = {}) {
  const engine = {
    chooseCameras: vi.fn(() => ({ ok: true as const, value: selectionOf(patch.auxCount ?? 20) })),
    measureTrimRects: vi.fn(() => ({ ok: true as const, value: Array.from({ length: 6 }, () => TALL) })),
    fitSheet,
    fitAuxGrid,
    captureSheet: vi.fn(async () => patch.captured ?? { ok: true as const, value: { png: new Blob(['aux sheet']) } }),
  };
  return { engine, deps: { renderer: {} as never, model: { geometry: {} } as unknown as LoadedModel, engine: engine as never, listCanvases: () => patch.canvases ?? CANVASES, maxRenderPx: 8192, snapshotLook: () => ({}) as never } };
}
const request = (plan: CustomPlanRecord, tileBorder = false) => ({ plan, atlasRender: 'grey' as const, tileBorder });

describe('previewAuxSheet (custom R51)', () => {
  it('custom R51 a plan without the aux sheet is refused and nothing is chosen or drawn', async () => {
    const { engine, deps } = makeDeps();
    const result = await previewAuxSheet(request(planOf([[0]], false)), deps, hooks);
    expect(result.ok).toBe(false);
    expect(engine.chooseCameras).not.toHaveBeenCalled();
    expect(engine.captureSheet).not.toHaveBeenCalled();
  });

  it('custom R51 chooses the aux views for the plan as it stands: only the assigned cores count, 10 to 20 views', async () => {
    const { engine, deps } = makeDeps();
    await previewAuxSheet(request(planOf([[0], [2, 5]])), deps, hooks);
    const options = (engine.chooseCameras.mock.calls[0] as unknown[])[2] as { enabledCores: number[]; maxAux: number; minAux: number };
    expect(options.enabledCores).toEqual([0, 2, 5]);
    expect([options.minAux, options.maxAux]).toEqual([10, 20]);
  });

  it('custom-cameras R20 the aux views of a plan with user cameras are chosen with them as the core views', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const { engine, deps } = makeDeps();
    await previewAuxSheet(request({ ...planOf([[0]]), userCameras: [camera] }), deps, hooks);
    expect(engine.chooseCameras).toHaveBeenCalled();
    expect((engine.chooseCameras.mock.calls[0] as unknown[])[2]).toMatchObject({ coreViews: [camera] });
  });

  it('custom R51 draws one aux sheet of the chosen aux cameras at the aux position, and returns its picture', async () => {
    const { engine, deps } = makeDeps();
    const result = await previewAuxSheet(request(planOf([[0], [1]])), deps, hooks);
    if (!result.ok) throw new Error(result.error);
    expect(await result.value.text()).toBe('aux sheet');
    const [, , job] = engine.captureSheet.mock.calls[0] as unknown as [unknown, unknown, { kind: string; imageIndex: number; cameras: RigCameraRecord[] }];
    expect(job.kind).toBe('aux');
    expect(job.imageIndex).toBe(2); // after the two core sheets
    expect(job.cameras.map((c) => c.id)).toEqual(Array.from({ length: 20 }, (_, i) => `aux-${i}`));
  });

  it('custom R51 draws with the panel render and tile border', async () => {
    const { engine, deps } = makeDeps();
    await previewAuxSheet(request(planOf([[0]]), true), deps, hooks);
    const options = (engine.captureSheet.mock.calls[0] as unknown[])[4] as { tileBorder?: boolean };
    expect(options.tileBorder).toBe(true);
  });

  it('custom R51 a model that offers no size for the aux views comes back as a message', async () => {
    const { deps } = makeDeps({ canvases: [] });
    const result = await previewAuxSheet(request(planOf([[0]])), deps, hooks);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/no image size/);
  });

  it('custom R51 a failed capture comes back as the engine message', async () => {
    const { deps } = makeDeps({ captured: { ok: false, error: { code: 'internal', message: 'GPU lost' } } });
    const result = await previewAuxSheet(request(planOf([[0]])), deps, hooks);
    expect(result).toEqual({ ok: false, error: 'GPU lost' });
  });
});

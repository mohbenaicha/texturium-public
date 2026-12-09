import { describe, expect, it, vi } from 'vitest';
import { captureMaskAtlas, captureMaskViews, maskSnapshotOptions, type CaptureMaskViewsDeps } from '../../../src/app/generate/captureMaskViews';
import { MASK_ATLAS_BACKGROUND } from '../../../src/projection/engine';
import type { RigCameraRecord, SelectionResult } from '../../../src/projection/engine';

const rig = (index: number): RigCameraRecord => ({ id: `core-${index}`, role: index < 6 ? 'core' : 'aux', name: `n${index}` }) as unknown as RigCameraRecord;
const selection = (): SelectionResult => ({
  selection: { options: {}, auxCameraIds: ['aux-6', 'aux-7'], requiredAuxCount: 1, baseCoveragePct: 90, finalCoveragePct: 99, stopReason: 'goal', candidateCount: 10, idRenderSizePx: 64 },
  cameras: Array.from({ length: 8 }, (_, i) => rig(i)),
  curve: [],
  diagnostics: { allCandidatesPct: 0, baseAnyAnglePct: 0, allAnyAnglePct: 0 },
} as unknown as SelectionResult);

function makeDeps(patch: Partial<CaptureMaskViewsDeps['engine']> = {}) {
  const albedo = { width: 8, height: 8, close: vi.fn() } as unknown as ImageBitmap;
  const calls = { choose: [] as unknown[], atlas: [] as { cameras: RigCameraRecord[]; size: number; options: unknown }[], sheet: [] as { cameras: RigCameraRecord[]; labels: readonly string[]; maxSidePx: number }[] };
  const engine = {
    chooseCameras: vi.fn((_r: unknown, _m: unknown, options: unknown) => {
      calls.choose.push(options);
      return { ok: true as const, value: selection() };
    }),
    captureAtlas: vi.fn(async (_r: unknown, _m: unknown, chosen: SelectionResult, size: number, _hooks: unknown, options: unknown) => {
      calls.atlas.push({ cameras: chosen.cameras, size, options });
      return { ok: true as const, value: { png: new Blob(['atlas']), atlas: { kind: 'core' }, cameras: chosen.cameras } };
    }),
    captureLabelledSheet: vi.fn(async (_r: unknown, _m: unknown, _a: unknown, cameras: RigCameraRecord[], labels: readonly string[], options: { maxSidePx: number }) => {
      calls.sheet.push({ cameras, labels, maxSidePx: options.maxSidePx });
      return { ok: true as const, value: new Blob(['sheet']) };
    }),
    ...patch,
  };
  const deps = { renderer: {}, model: {}, engine, signal: new AbortController().signal } as unknown as CaptureMaskViewsDeps;
  return { deps, albedo, calls, engine };
}

describe('captureMaskViews (mask-generation R4, R6)', () => {
  it('mask-generation R4 asks for the six core cameras only: no auxiliary and no fill views', async () => {
    const { deps, albedo, calls } = makeDeps();
    await captureMaskViews({ atlasSizePx: 1024, sheetMaxPx: 1024 }, albedo, deps);
    expect(calls.choose[0]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0 });
    expect(calls.atlas[0]!.cameras).toHaveLength(6);
  });

  it('mask-generation R4 the atlas is drawn unlit from the albedo on mid grey with no tile border, at the panel\'s size', async () => {
    const { deps, albedo, calls } = makeDeps();
    await captureMaskViews({ atlasSizePx: 2048, sheetMaxPx: 1024 }, albedo, deps);
    expect(calls.atlas[0]!.size).toBe(2048);
    expect(calls.atlas[0]!.options).toEqual({ style: { kind: 'albedo', image: albedo }, background: MASK_ATLAS_BACKGROUND, tileBorder: false });
    expect(calls.atlas[0]!.options).toEqual(maskSnapshotOptions(albedo)); // the one look every mask picture uses (mask-generation R23)
  });

  it('mask-generation R23 the atlas alone is captured without the labelled sheet, with the same cameras and look', async () => {
    const { deps, albedo, calls } = makeDeps();
    const result = await captureMaskAtlas({ atlasSizePx: 1024 }, albedo, deps);
    expect(result.ok).toBe(true);
    expect(calls.sheet).toHaveLength(0);
    expect(calls.atlas[0]!.cameras).toHaveLength(6);
    expect(calls.atlas[0]!.options).toEqual(maskSnapshotOptions(albedo));
  });

  it('mask-generation R6 the labelled sheet comes from the same six cameras as the atlas, with the view names, at the enhancer size', async () => {
    const { deps, albedo, calls } = makeDeps();
    const result = await captureMaskViews({ atlasSizePx: 1024, sheetMaxPx: 768 }, albedo, deps);
    expect(calls.sheet[0]!.cameras).toEqual(calls.atlas[0]!.cameras);
    expect(calls.sheet[0]!.labels).toEqual(['front', 'right', 'back', 'left', 'top', 'bottom']);
    expect(calls.sheet[0]!.maxSidePx).toBe(768);
    expect(result.ok && await result.value.sheetPng.text()).toBe('sheet');
  });

  it('mask-generation R4 the selection handed back lists no auxiliary view', async () => {
    const { deps, albedo } = makeDeps();
    const result = await captureMaskViews({ atlasSizePx: 1024, sheetMaxPx: 1024 }, albedo, deps);
    expect(result.ok && result.value.selection.selection.auxCameraIds).toEqual([]);
    expect(result.ok && result.value.selection.selection.requiredAuxCount).toBe(0);
    expect(result.ok && result.value.selection.cameras).toHaveLength(6);
  });

  it('mask-generation R4 a capture failure is returned as it is and no sheet is taken', async () => {
    const { deps, albedo, engine } = makeDeps({ captureAtlas: vi.fn(async () => ({ ok: false as const, error: { code: 'internal' as const, message: 'no snapshot' } })) as never });
    const result = await captureMaskViews({ atlasSizePx: 1024, sheetMaxPx: 1024 }, albedo, deps);
    expect(!result.ok && result.error.message).toBe('no snapshot');
    expect(engine.captureLabelledSheet).not.toHaveBeenCalled();
  });
});

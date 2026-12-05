import { describe, expect, it } from 'vitest';
import { buildSnapshotOptions } from '../../src/app/captureViews';
import { gatherMeasurements } from '../../src/app/generate/captureCustomSheets';
import { maskSnapshotOptions } from '../../src/app/generate/captureMaskViews';
import type { CustomPlanRecord } from '../../src/generation';

const look = () => ({}) as never;
const plan = { sheets: [{ cameras: [0], settings: {} }], aux: null } as unknown as CustomPlanRecord;
const hooks = { signal: new AbortController().signal, onProgress: () => undefined };

const measure = (trim: { x: number; y: number; w: number; h: number }) => {
  const engine = {
    chooseCameras: () => ({ ok: true as const, value: { cameras: [], selection: { auxCameraIds: [] } } }),
    measureTrimRects: () => ({ ok: true as const, value: [trim] }),
  };
  const measured = gatherMeasurements(plan, { renderer: {} as never, model: { geometry: {} } as never, engine: engine as never }, hooks);
  if (!measured.ok) throw new Error(measured.error.message);
  return measured.value.trims[0]!;
};

describe('view marks in captures (snapshot-orientation)', () => {
  it('R6 colour runs ask for the marks, whatever the render', () => {
    expect(buildSnapshotOptions('grey', false, look)).toEqual({ style: { kind: 'grey' }, viewMarks: true });
    expect(buildSnapshotOptions('depth', true, look)).toEqual({ style: { kind: 'depth' }, tileBorder: true, viewMarks: true });
  });

  it('R6 mask pictures do not', () => {
    expect(maskSnapshotOptions({} as ImageBitmap).viewMarks).toBeUndefined();
  });

  it('R5 a custom tile is the silhouette box grown by 1 % of the square on every side', () => {
    const grown = measure({ x: 0.3, y: 0.05, w: 0.4, h: 0.9 });
    expect(grown.x).toBeCloseTo(0.29, 2);
    expect(grown.y).toBeCloseTo(0.04, 2);
    expect(grown.w).toBeCloseTo(0.42, 2);
    expect(grown.h).toBeCloseTo(0.92, 2);
  });

  it('R5 the grown box stays inside the square', () => {
    expect(measure({ x: 0, y: 0, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

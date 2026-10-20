import { describe, expect, it } from 'vitest';
import { DEFAULT_SELECTION_OPTIONS, type SelectionOptions } from '../../../../src/projection/engine/rig/rigTypes';
import { selectViews } from '../../../../src/projection/engine/rig/selectViews';

// 10 equal faces. Candidate sets are lists of the faces each camera covers.
function flags(faces: number[], total = 10): Uint8Array {
  const out = new Uint8Array(total);
  for (const face of faces) out[face] = 1;
  return out;
}
const areas = new Float32Array(10).fill(1);
const withRule = (patch: Partial<SelectionOptions>): SelectionOptions => ({ ...DEFAULT_SELECTION_OPTIONS, ...patch });

// 6 core candidates (cover faces 0-3 together), then aux candidates.
function candidates(aux: number[][]): Uint8Array[] {
  return [flags([0]), flags([1]), flags([2]), flags([3]), flags([]), flags([]), ...aux.map((f) => flags(f))];
}
const labels = (n: number): string[] => Array.from({ length: n }, (_, i) => `c${i}`);

function run(aux: number[][], options: SelectionOptions) {
  const coverage = candidates(aux);
  return selectViews({ coverage, faceAreas: areas, coreCount: 6, labels: labels(coverage.length), options });
}

describe('selectViews', () => {
  it('R6 each step takes the candidate that adds the most uncovered area', () => {
    // After the core views faces 0-3 are covered. Candidate A adds 2 new faces, B adds 3, C adds 1.
    const result = run([[4, 5], [4, 5, 6], [9]], withRule({ stopRule: 'count', count: 2 }));
    expect(result.auxIndices).toEqual([7, 8]); // B first (3 faces), then C (A adds nothing once B is in)
    expect(result.curve.map((p) => p.gainPct)).toEqual([40, 30, 10]); // first entry is the core-only coverage
  });

  it('R6 the coverage curve is monotonic and starts at the core-only coverage', () => {
    const result = run([[4, 5], [4, 5, 6], [7], [8]], withRule({ stopRule: 'count', count: 4 }));
    expect(result.baseCoveragePct).toBe(40);
    const values = result.curve.map((p) => p.coveragePct);
    expect(values[0]).toBe(40);
    for (let i = 1; i < values.length; i += 1) expect(values[i]!).toBeGreaterThan(values[i - 1]!);
    expect(result.finalCoveragePct).toBe(values[values.length - 1]);
  });

  it('R7 the goal rule stops as soon as coverage reaches the goal', () => {
    const result = run([[4, 5, 6, 7], [8, 9]], withRule({ stopRule: 'goal', goalPct: 90 }));
    expect(result.auxIndices).toEqual([6, 7]);
    expect(result.stopReason).toBe('goal');
    expect(result.finalCoveragePct).toBe(100);
  });

  it('R7 the goal rule stops with zero aux views when the core views already reach the goal', () => {
    const result = run([[4]], withRule({ stopRule: 'goal', goalPct: 40 }));
    expect(result.auxIndices).toEqual([]);
    expect(result.stopReason).toBe('goal');
  });

  it('TestR7_default_rule_is_hunyuan_and_stops_when_the_best_next_view_adds_one_percent_or_less', () => {
    expect(DEFAULT_SELECTION_OPTIONS.stopRule).toBe('hunyuan');
    expect(DEFAULT_SELECTION_OPTIONS.minGainPct).toBe(1);
    // Faces 0-8 are 1.0 each, face 9 is 0.05 (0.55% of the area): the second aux view is not worth taking.
    const faceAreas = new Float32Array(10).fill(1);
    faceAreas[9] = 0.05;
    const coverage = candidates([[4, 5, 6], [9]]);
    const result = selectViews({ coverage, faceAreas, coreCount: 6, labels: labels(coverage.length), options: DEFAULT_SELECTION_OPTIONS });
    expect(result.auxIndices).toEqual([6]);
    expect(result.stopReason).toBe('min-gain');
  });

  it('R7 the count rule yields exactly N aux views and records count', () => {
    const result = run([[4], [5], [6], [7]], withRule({ stopRule: 'count', count: 2 }));
    expect(result.auxIndices).toHaveLength(2);
    expect(result.stopReason).toBe('count');
  });

  it('R7 the count rule stops with no-gain when no remaining candidate adds area', () => {
    const result = run([[4], [4]], withRule({ stopRule: 'count', count: 2 }));
    expect(result.auxIndices).toHaveLength(1);
    expect(result.stopReason).toBe('no-gain');
  });

  it('R7 the count rule stops with exhausted when every candidate was used', () => {
    const result = run([[4], [5]], withRule({ stopRule: 'count', count: 5 }));
    expect(result.auxIndices).toHaveLength(2);
    expect(result.stopReason).toBe('exhausted');
  });

  it('R7 the Hunyuan rule stops when the best next view adds no more than the minimum gain', () => {
    // Gains: 3 faces (30%), then 1 face (10%). With minGainPct 10 the second view is refused.
    const result = run([[4, 5, 6], [7]], withRule({ stopRule: 'hunyuan', minGainPct: 10 }));
    expect(result.auxIndices).toEqual([6]);
    expect(result.stopReason).toBe('min-gain');
  });

  it('R7 the Hunyuan rule defaults to a 1% minimum gain', () => {
    const wide = new Float32Array(200).fill(1);
    const cover = [flags([], 200), flags([], 200), flags([], 200), flags([], 200), flags([], 200), flags([], 200), flags([0, 1, 2], 200), flags([3], 200)];
    const result = selectViews({
      coverage: cover,
      faceAreas: wide,
      coreCount: 6,
      labels: labels(cover.length),
      options: withRule({ stopRule: 'hunyuan' }),
    });
    expect(result.auxIndices).toEqual([6]); // 3/200 = 1.5% passes, then 1/200 = 0.5% is under the 1% default
    expect(result.stopReason).toBe('min-gain');
  });

  it('R7 the hard cap stops the goal rule at maxAux and records cap', () => {
    const many = Array.from({ length: 6 }, (_, i) => [4 + (i % 6)]);
    const result = run(many, withRule({ stopRule: 'goal', goalPct: 100, maxAux: 3 }));
    expect(result.auxIndices).toHaveLength(3);
    expect(result.stopReason).toBe('cap');
  });

  it('R7 a forced count above the cap is limited by the cap', () => {
    const many = Array.from({ length: 6 }, (_, i) => [4 + i]);
    const result = run(many, withRule({ stopRule: 'count', count: 5, maxAux: 2 }));
    expect(result.auxIndices).toHaveLength(2);
    expect(result.stopReason).toBe('cap');
  });

  it('R7 the run records the coverage reached and never selects a core candidate as aux', () => {
    const result = run([[4, 5]], withRule({ stopRule: 'count', count: 1 }));
    expect(result.finalCoveragePct).toBe(60);
    expect(result.auxIndices.every((i) => i >= 6)).toBe(true);
  });

  it('R6 areas weight the choice: one large face beats two small ones', () => {
    const weighted = new Float32Array([1, 1, 1, 1, 5, 1, 1, 1, 1, 1]);
    const coverage = candidates([[5, 6], [4]]);
    const result = selectViews({
      coverage,
      faceAreas: weighted,
      coreCount: 6,
      labels: labels(coverage.length),
      options: withRule({ stopRule: 'count', count: 1 }),
    });
    expect(result.auxIndices).toEqual([7]);
  });

  it('R7 never picks more than 30 aux views, whatever count and maxAux the caller passes', () => {
    const total = 50;
    const faceAreas = new Float32Array(total).fill(1);
    const coverage = [
      ...Array.from({ length: 6 }, () => new Uint8Array(total)),
      ...Array.from({ length: 40 }, (_, k) => flags([6 + k], total)), // 40 candidates that each add one new face
    ];
    const result = selectViews({
      coverage,
      faceAreas,
      coreCount: 6,
      labels: labels(coverage.length),
      options: withRule({ stopRule: 'count', count: 40, maxAux: 40 }),
    });
    expect(result.auxIndices).toHaveLength(30);
    expect(result.stopReason).toBe('cap');
  });
});

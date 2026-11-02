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

  it('TestR7_default_rule_is_hunyuan_and_stops_when_the_best_next_view_adds_half_a_percent_or_less', () => {
    expect(DEFAULT_SELECTION_OPTIONS.stopRule).toBe('hunyuan');
    expect(DEFAULT_SELECTION_OPTIONS.minGainPct).toBe(0.5);
    // Faces 0-8 are 1.0 each, face 9 is 0.04 (0.44% of the area): the second aux view is not worth taking.
    const faceAreas = new Float32Array(10).fill(1);
    faceAreas[9] = 0.04;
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

  it('R7 the Hunyuan rule defaults to a 0.5% minimum gain: 0.6% is taken, 0.4% and exactly 0.5% are not', () => {
    const faces = 500;
    const selectWith = (gainFaces: number) => {
      const cover = [...Array.from({ length: 6 }, () => flags([], faces)), flags([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], faces), flags(Array.from({ length: gainFaces }, (_, k) => 10 + k), faces)];
      return selectViews({ coverage: cover, faceAreas: new Float32Array(faces).fill(1), coreCount: 6, labels: labels(cover.length), options: withRule({ stopRule: 'hunyuan' }) });
    };
    expect(selectWith(3).auxIndices).toEqual([6, 7]); // 3/500 = 0.6% is above 0.5%
    expect(selectWith(2).auxIndices).toEqual([6]); // 2/500 = 0.4%
    expect(selectWith(2).stopReason).toBe('min-gain');
    const exact = [...Array.from({ length: 6 }, () => flags([], 200)), flags([0, 1, 2], 200), flags([3], 200)];
    const atBoundary = selectViews({ coverage: exact, faceAreas: new Float32Array(200).fill(1), coreCount: 6, labels: labels(exact.length), options: withRule({ stopRule: 'hunyuan' }) });
    expect(atBoundary.auxIndices).toEqual([6]); // 1/200 = exactly 0.5% is not above the minimum
  });

  describe('R50 extra views', () => {
    // Gains 30%, 10%, 10%, 10% (faces 4-6, 7, 8, 9). A 10% minimum gain stops at 10% (not above), so one view is required.
    const aux = [[4, 5, 6], [7], [8], [9]];
    const hunyuan = withRule({ stopRule: 'hunyuan', minGainPct: 10 });

    it('TestR50_hunyuan_continues_the_same_greedy_order_after_the_stop_and_returns_the_rest_as_extra_views', () => {
      const result = run(aux, hunyuan);
      expect(result.auxIndices).toEqual([6]);
      expect(result.extraIndices).toEqual([7, 8, 9]);
      const everything = run(aux, withRule({ stopRule: 'count', count: 4 }));
      expect([...result.auxIndices, ...result.extraIndices]).toEqual(everything.auxIndices); // the required views are a prefix
    });

    it('TestR50_stop_reason_final_coverage_and_curve_describe_the_required_views_only', () => {
      const result = run(aux, hunyuan);
      expect(result.stopReason).toBe('min-gain');
      expect(result.finalCoveragePct).toBe(70);
      expect(result.curve.map((point) => point.count)).toEqual([0, 1]);
    });

    it('TestR50_extra_views_stop_at_the_cap_counting_the_required_views', () => {
      const result = run(aux, withRule({ stopRule: 'hunyuan', minGainPct: 10, maxAux: 3 }));
      expect(result.auxIndices).toEqual([6]);
      expect(result.extraIndices).toEqual([7, 8]);
    });

    it('TestR50_extra_views_stop_when_no_candidate_adds_area', () => {
      const result = run([[4, 5, 6], [7], [7]], hunyuan);
      expect(result.extraIndices).toEqual([7]);
    });

    it('TestR50_there_are_no_extra_views_when_the_cap_is_reached_by_the_required_views', () => {
      const result = run(aux, withRule({ stopRule: 'hunyuan', minGainPct: 5, maxAux: 2 }));
      expect(result.auxIndices).toHaveLength(2);
      expect(result.extraIndices).toEqual([]);
    });

    it('TestR50_the_goal_and_count_rules_return_no_extra_views', () => {
      expect(run(aux, withRule({ stopRule: 'count', count: 1 })).extraIndices).toEqual([]);
      expect(run(aux, withRule({ stopRule: 'goal', goalPct: 60 })).extraIndices).toEqual([]);
    });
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

describe('selectViews for a custom plan', () => {
  // Cores cover faces 0-3 one each; aux candidates add faces 4.. one each.
  const total = 30;
  const customAreas = new Float32Array(total).fill(1);
  const coverageOf = (auxCount: number): Uint8Array[] => [
    flags([0], total), flags([1], total), flags([2], total), flags([3], total), flags([], total), flags([], total),
    ...Array.from({ length: auxCount }, (_, k) => flags([4 + k], total)),
  ];
  const pick = (auxCount: number, extra: { baselineCores?: number[]; options?: Partial<SelectionOptions> }) => {
    const coverage = coverageOf(auxCount);
    return selectViews({ coverage, faceAreas: customAreas, coreCount: 6, labels: labels(coverage.length), options: withRule(extra.options ?? {}), baselineCores: extra.baselineCores });
  };

  it('custom R10 the baseline counts only the cores that are assigned', () => {
    expect(pick(3, { baselineCores: [0, 1] }).baseCoveragePct).toBeCloseTo((100 * 2) / total, 1);
    expect(pick(3, {}).baseCoveragePct).toBeCloseTo((100 * 4) / total, 1);
  });

  it('custom R10 an unassigned core\'s area is left for the aux views to pick up', () => {
    const result = pick(3, { baselineCores: [0, 1], options: { stopRule: 'count', count: 3 } });
    expect(result.auxIndices).toHaveLength(3);
  });

  it('custom R10 minAux takes more views after the gain rule stops, even views that add nothing', () => {
    // Only 2 aux candidates add area; the rest duplicate face 4 (no gain once it is covered).
    const coverage = [...coverageOf(0), flags([4], total), flags([5], total), ...Array.from({ length: 12 }, () => flags([4], total))];
    const result = selectViews({ coverage, faceAreas: customAreas, coreCount: 6, labels: labels(coverage.length), options: withRule({ minGainPct: 0.5 }), minAux: 10 });
    expect(result.auxIndices.length + result.extraIndices.length).toBe(10);
    expect(new Set([...result.auxIndices, ...result.extraIndices]).size).toBe(10);
  });

  it('custom R10 minAux stops when there are not enough candidates and never exceeds maxAux', () => {
    expect(pick(4, { options: { maxAux: 20 } }).auxIndices.length).toBeLessThanOrEqual(20);
    const few = selectViews({ coverage: coverageOf(4), faceAreas: customAreas, coreCount: 6, labels: labels(10), options: withRule({}), minAux: 10 });
    expect(few.auxIndices.length + few.extraIndices.length).toBe(4);
    const many = selectViews({ coverage: coverageOf(25), faceAreas: customAreas, coreCount: 6, labels: labels(31), options: withRule({ maxAux: 20 }), minAux: 10 });
    expect(many.auxIndices.length + many.extraIndices.length).toBeLessThanOrEqual(20);
  });
});

import {
  DEFAULT_SELECTION_OPTIONS,
  MAX_AUX_VIEWS,
  type CurvePoint,
  type SelectionOptions,
  type SelectionStopReason,
} from './rigTypes';

interface ViewSelectionInput {
  coverage: Uint8Array[]; // per candidate: 1 where the triangle is covered by that candidate (visible and facing)
  faceAreas: Float32Array;
  coreCount: number; // the first coreCount candidates are core views and always kept
  labels: string[];
  options: SelectionOptions;
  baselineCores?: readonly number[] | undefined; // custom R10: the core candidates whose coverage is the baseline (the assigned ones); all by default
  minAux?: number | undefined; // custom R10: at least this many aux views, taking the next best (even with no gain) after the stop rule fires
}

interface ViewSelection {
  auxIndices: number[]; // indices into the candidate list, in pick order
  extraIndices: number[]; // R50: the further picks after the Hunyuan stop, same loop and order; empty under every other rule
  baseCoveragePct: number;
  finalCoveragePct: number;
  stopReason: SelectionStopReason;
  curve: CurvePoint[]; // entry 0 is the core views alone
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

// R6, R7: greedy pick of the aux views that add the most not-yet-covered surface area, until a stop rule fires.
export function selectViews(input: ViewSelectionInput): ViewSelection {
  const { coverage, faceAreas, coreCount, labels, options, baselineCores, minAux } = input;
  const faceCount = faceAreas.length;
  let totalArea = 0;
  for (let face = 0; face < faceCount; face += 1) totalArea += faceAreas[face]!;

  const covered = new Uint8Array(faceCount);
  let coveredArea = 0;
  const addCoverage = (flags: Uint8Array): void => {
    for (let face = 0; face < faceCount; face += 1) {
      if (flags[face] === 1 && covered[face] === 0) {
        covered[face] = 1;
        coveredArea += faceAreas[face]!;
      }
    }
  };
  const gainOf = (flags: Uint8Array): number => {
    let gain = 0;
    for (let face = 0; face < faceCount; face += 1) if (flags[face] === 1 && covered[face] === 0) gain += faceAreas[face]!;
    return gain;
  };
  const percent = (area: number): number => (totalArea > 0 ? round2((100 * area) / totalArea) : 0);

  for (const i of baselineCores ?? Array.from({ length: coreCount }, (_, core) => core)) addCoverage(coverage[i]!);
  const baseCoveragePct = percent(coveredArea);
  const curve: CurvePoint[] = [{ label: 'Core views only', count: 0, coveragePct: baseCoveragePct, gainPct: baseCoveragePct }];

  const goalPct = options.goalPct ?? DEFAULT_SELECTION_OPTIONS.goalPct!;
  const minGainPct = options.minGainPct ?? DEFAULT_SELECTION_OPTIONS.minGainPct!;
  const forcedCount = options.stopRule === 'count' ? (options.count ?? 0) : null;
  const cap = Math.min(MAX_AUX_VIEWS, options.maxAux, forcedCount ?? options.maxAux);
  const wanted = Math.min(minAux ?? 0, MAX_AUX_VIEWS, options.maxAux);

  const remaining = new Set<number>();
  for (let i = coreCount; i < coverage.length; i += 1) remaining.add(i);
  const pickBest = (): { best: number; bestGain: number } => {
    let best = -1;
    let bestGain = 0;
    for (const candidate of remaining) {
      const gain = gainOf(coverage[candidate]!);
      if (gain > bestGain) {
        bestGain = gain;
        best = candidate;
      }
    }
    return { best, bestGain };
  };
  const auxIndices: number[] = [];
  let stopReason: SelectionStopReason = 'goal';

  while (true) {
    if (options.stopRule === 'goal' && totalArea > 0 && (100 * coveredArea) / totalArea >= goalPct - 1e-9) {
      stopReason = 'goal';
      break;
    }
    if (remaining.size === 0) {
      stopReason = 'exhausted';
      break;
    }
    if (auxIndices.length >= cap) {
      stopReason = forcedCount !== null && auxIndices.length >= forcedCount ? 'count' : 'cap';
      break;
    }
    const { best, bestGain } = pickBest();
    if (best < 0 || bestGain <= 0) {
      stopReason = 'no-gain';
      break;
    }
    if (options.stopRule === 'hunyuan' && (100 * bestGain) / totalArea <= minGainPct) {
      stopReason = 'min-gain';
      break;
    }
    remaining.delete(best);
    auxIndices.push(best);
    addCoverage(coverage[best]!);
    curve.push({
      label: labels[best] ?? `Candidate ${best}`,
      count: auxIndices.length,
      coveragePct: percent(coveredArea),
      gainPct: percent(bestGain),
    });
  }

  const finalCoveragePct = percent(coveredArea);

  // R50: past the Hunyuan stop the same greedy loop goes on for the fill views; the reported coverage and curve stay those of the required views.
  const extraIndices: number[] = [];
  if (stopReason === 'min-gain') {
    while (auxIndices.length + extraIndices.length < cap) {
      const { best, bestGain } = pickBest();
      if (best < 0 || bestGain <= 0) break;
      remaining.delete(best);
      extraIndices.push(best);
      addCoverage(coverage[best]!);
    }
  }
  // Custom R10: the minimum is reached by the next best views, then by the lowest-numbered ones when none adds area.
  while (auxIndices.length + extraIndices.length < wanted && remaining.size > 0) {
    const { best } = pickBest();
    const next = best >= 0 ? best : Math.min(...remaining);
    remaining.delete(next);
    extraIndices.push(next);
    addCoverage(coverage[next]!);
  }
  return { auxIndices, extraIndices, baseCoveragePct, finalCoveragePct, stopReason, curve };
}

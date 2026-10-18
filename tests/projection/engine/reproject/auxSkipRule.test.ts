import { describe, expect, it } from 'vitest';
import { decideAuxSkip, markUsableAsCovered } from '../../../../src/projection/engine/reproject/auxSkipRule';

// `usable` texels in a row of flags, the first `covered` of them already covered.
function flags(total: number, usable: number, covered: number): { usable: Uint8Array; covered: Uint8Array } {
  const usableFlags = new Uint8Array(total);
  const coveredFlags = new Uint8Array(total);
  for (let i = 0; i < usable; i += 1) usableFlags[i] = 1;
  for (let i = 0; i < covered; i += 1) coveredFlags[i] = 1;
  return { usable: usableFlags, covered: coveredFlags };
}

describe('decideAuxSkip', () => {
  it('test_r17_skips_a_view_when_more_than_99_percent_of_its_usable_texels_are_covered', () => {
    const { usable, covered } = flags(2000, 1000, 991);
    const decision = decideAuxSkip(usable, covered);
    expect(decision.skipped).toBe(true);
    expect(decision.usableTexels).toBe(1000);
    expect(decision.coveredTexels).toBe(991);
    expect(decision.alreadyCoveredPct).toBeCloseTo(99.1, 6);
  });

  it('test_r17_keeps_a_view_at_exactly_99_percent_because_the_rule_says_more_than', () => {
    const { usable, covered } = flags(200, 100, 99);
    expect(decideAuxSkip(usable, covered).skipped).toBe(false);
  });

  it('test_r17_keeps_a_view_that_adds_new_texels', () => {
    const { usable, covered } = flags(200, 100, 40);
    const decision = decideAuxSkip(usable, covered);
    expect(decision.skipped).toBe(false);
    expect(decision.alreadyCoveredPct).toBeCloseTo(40, 6);
  });

  it('test_r17_skips_a_view_with_no_usable_texels', () => {
    const decision = decideAuxSkip(new Uint8Array(50), new Uint8Array(50));
    expect(decision.skipped).toBe(true);
    expect(decision.usableTexels).toBe(0);
  });

  it('test_r17_counts_only_usable_texels_so_coverage_elsewhere_does_not_help', () => {
    const usable = new Uint8Array(100);
    const covered = new Uint8Array(100).fill(1);
    usable.fill(1, 0, 10);
    covered.fill(0, 0, 10); // all ten usable texels uncovered, the other 90 texels covered
    expect(decideAuxSkip(usable, covered).skipped).toBe(false);
  });
});

describe('markUsableAsCovered', () => {
  it('test_r17_adds_the_usable_texels_of_an_accumulated_view_to_the_covered_set', () => {
    const { usable, covered } = flags(10, 6, 2);
    markUsableAsCovered(usable, covered);
    expect(Array.from(covered)).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
  });
});

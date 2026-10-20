import { describe, expect, it } from 'vitest';
import { searchAuxSide } from '../../../../../src/projection/engine/capture/layout/searchAuxSide';

describe('searchAuxSide', () => {
  it('TestR49_it_returns_the_largest_side_that_fits', () => {
    expect(searchAuxSide((side) => side <= 200, 143, 450, 10)).toBe(200);
  });

  it('TestR49_nothing_is_returned_when_even_the_smallest_side_does_not_fit', () => {
    expect(searchAuxSide(() => false, 143, 450, 10)).toBeNull();
  });

  it('TestR49_the_largest_side_is_returned_when_everything_fits', () => {
    expect(searchAuxSide(() => true, 143, 450, 10)).toBe(450);
  });

  it('TestR49_the_smallest_side_is_returned_when_only_it_fits', () => {
    expect(searchAuxSide((side) => side <= 143, 143, 450, 10)).toBe(143);
  });

  it('TestR49_the_result_always_fits_even_when_the_fitting_sides_are_not_one_range', () => {
    const fits = (side: number) => side <= 150 || (side >= 300 && side <= 320);
    const found = searchAuxSide(fits, 143, 450, 10)!;
    expect(fits(found)).toBe(true);
  });

  it('TestR49_a_limited_number_of_steps_still_returns_a_side_that_fits', () => {
    const asked: number[] = [];
    const found = searchAuxSide((side) => (asked.push(side), side <= 301), 143, 450, 2)!;
    expect(found).toBeLessThanOrEqual(301);
    expect(found).toBeGreaterThanOrEqual(143);
    expect(asked.length).toBeLessThanOrEqual(3);
  });
});

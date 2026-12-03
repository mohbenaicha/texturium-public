import { describe, expect, it } from 'vitest';
import { edgeProfile } from '../../../../src/projection/engine/weights/edgeProfile';
import { computeGainWeight } from '../../../../src/projection/engine/weights/gainWeight';
import { computeExclusiveness } from '../../../../src/projection/engine/weights/layerExclusivity';
import {
  addDragStep,
  computeEqualizeStored,
  computeHoldLevel,
  computeLevel,
  computeLevelExclusiveness,
  computeLevelWeight,
  computeStoredBrush,
  computeStoredRange,
  moveLevel,
  NO_DRAG_STEPS,
  offsetLevel,
  type DragSteps,
} from '../../../../src/projection/engine/weights/levelRule';

const RMAX = 100;
const DEPTHS = [0, 25, 50, 75, 100];
const VALUES = Array.from({ length: 41 }, (_, i) => i / 40);
const weightAt = (value: number, level: number, r: number): number => computeLevelWeight(computeStoredBrush(level, value), value, edgeProfile(value, r, RMAX));
const stepsOf = (amounts: number[]): DragSteps => amounts.reduce(addDragStep, NO_DRAG_STEPS);
const drag = (level: number, amounts: number[]): number => moveLevel(level, stepsOf(amounts));

function createRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

describe('level weight', () => {
  it('r60 an unbrushed spot weighs as the layer value did', () => {
    for (const value of VALUES) for (const r of DEPTHS) expect(weightAt(value, value, r)).toBeCloseTo(edgeProfile(value, r, RMAX), 9);
  });

  it('r60 a brushed spot on a layer at 0.5 weighs as its gain did', () => {
    for (const stored of VALUES.map((v) => v * 2)) expect(computeLevelWeight(stored, 0.5, 1)).toBeCloseTo(computeGainWeight(stored), 9);
  });

  it('r60 level 0 weighs 0 and the brush can lift a layer at 0', () => {
    for (const value of VALUES) for (const r of DEPTHS) expect(weightAt(value, 0, r)).toBeCloseTo(0, 9);
    for (const r of DEPTHS) expect(weightAt(0, 1, r)).toBeGreaterThan(0);
  });

  it('r60 the stored value and the level convert both ways, within its range', () => {
    expect(computeStoredBrush(0.7, 0.7)).toBe(1);
    expect(computeLevel(0.2, computeStoredBrush(0.9, 0.2))).toBeCloseTo(0.9, 12);
    expect(computeStoredRange(0.2)).toEqual({ min: 0.6, max: 2.6 });
  });

  it('r61 takeover starts at level 0.9 whichever control brought it there', () => {
    for (const level of VALUES) expect(computeLevelExclusiveness(level)).toBeCloseTo(computeExclusiveness(level, 0), 12);
    expect(computeLevelExclusiveness(0.9)).toBe(0);
    expect(computeLevelExclusiveness(1)).toBe(1);
  });
});

describe('layer drag', () => {
  it('r63 any run of steps equals one shift, floor and ceiling', () => {
    const random = createRandom(7);
    for (let trial = 0; trial < 3000; trial += 1) {
      const amounts = Array.from({ length: 1 + Math.floor(random() * 12) }, () => random() * 3 - 1.5);
      const start = random();
      const oneByOne = amounts.reduce((level, amount) => moveLevel(level, addDragStep(NO_DRAG_STEPS, amount)), start);
      expect(drag(start, amounts)).toBeCloseTo(oneByOne, 9);
    }
  });

  it('r63 a patch keeps its lead until an end, then carries on', () => {
    expect(drag(0.8, [-0.3]) - drag(0.5, [-0.3])).toBeCloseTo(0.3, 9);
    expect(drag(0.5, [-0.5])).toBe(0);
    expect(drag(0.8, [-0.5])).toBeCloseTo(0.3, 9);
    expect(drag(0.8, [-0.9])).toBe(0);
  });

  it('r63 after both reach an end they come back level', () => {
    for (const end of [-2, 2]) expect(drag(0.8, [end, -end / 8])).toBe(drag(0.5, [end, -end / 8]));
  });

  it('r63 the top moves a quarter as fast', () => {
    expect(drag(0.9, [0.2])).toBeCloseTo(0.95, 9);
  });

  it('r64 Equalize and Restore carry a patch by the layer value change and never push it past 0.9', () => {
    expect(offsetLevel(0.7, 0.5, 0.6)).toBeCloseTo(0.8, 12);
    expect(offsetLevel(0.7, 0.5, 0.3)).toBeCloseTo(0.5, 12);
    expect(offsetLevel(0.85, 0.5, 0.7)).toBeCloseTo(0.9, 12);
    expect(offsetLevel(0.95, 0.5, 0.7)).toBeCloseTo(0.95, 12);
    expect(offsetLevel(0.95, 0.5, 0.3)).toBeCloseTo(0.75, 12);
    expect(offsetLevel(0.1, 0.5, 0.3)).toBe(0);
  });
});

describe('brush Equalize target', () => {
  it('r62 reaches the asked weight on either side of the layer value', () => {
    for (const value of [0.2, 0.5, 0.8]) {
      const edge = edgeProfile(value, 50, RMAX);
      for (const asked of [edge * 0.3, edge, edge + 0.5]) {
        const stored = computeEqualizeStored(asked, value, edge);
        expect(computeLevelWeight(stored, value, edge)).toBeCloseTo(asked, 6);
      }
    }
  });

  it('r62 never passes level 0.9', () => {
    for (const value of VALUES) {
      const stored = computeEqualizeStored(1000, value, edgeProfile(value, 50, RMAX));
      expect(computeLevel(value, stored)).toBeLessThanOrEqual(0.9 + 1e-9);
    }
  });
});

describe('latest raise wins', () => {
  // Two overlapping layers at one spot, with the rule's own functions: whoever was raised last holds the spot alone.
  it('r65 after any history of drags and brushing', () => {
    const random = createRandom(11);
    for (let trial = 0; trial < 4000; trial += 1) {
      const layers = [{ value: 0.5, level: 0.5 }, { value: 0.5, level: 0.5 }];
      const raise = (i: number, amount: number, brush: boolean): void => {
        const layer = layers[i]!;
        if (brush) layer.level += (1 - layer.level) * Math.min(1, amount);
        else {
          layer.value = drag(layer.value, [amount]);
          layer.level = drag(layer.level, [amount]);
        }
        if (amount <= 0) return;
        const other = layers[1 - i]!;
        other.level = Math.min(other.level, computeHoldLevel(computeLevelExclusiveness(layer.level)));
      };
      for (let n = 0; n < 8; n += 1) {
        const brush = random() < 0.5;
        raise(random() < 0.5 ? 0 : 1, brush ? random() : random() * 3 - 1.5, brush);
      }
      const winner = random() < 0.5 ? 0 : 1;
      raise(winner, 2, random() < 0.5);
      const own = layers[winner]!;
      const other = layers[1 - winner]!;
      const r = DEPTHS[trial % DEPTHS.length]!;
      const ownWeight = weightAt(own.value, own.level, r);
      const share = ownWeight / (ownWeight + weightAt(other.value, other.level, r) * (1 - computeLevelExclusiveness(own.level)));
      expect(own.level).toBeCloseTo(1, 9);
      expect(computeLevelExclusiveness(other.level)).toBeCloseTo(0, 9);
      expect(share).toBeCloseTo(1, 9);
    }
  });

  it('r65 the hold is full at the exclusive start and none below it', () => {
    expect(computeHoldLevel(0)).toBeCloseTo(1, 12);
    expect(computeHoldLevel(1)).toBeCloseTo(0.9, 12);
  });
});

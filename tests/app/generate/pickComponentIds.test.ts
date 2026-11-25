import { describe, expect, it } from 'vitest';
import { pickComponentIds } from '../../../src/app/generate/pickComponentIds';

const existing = [{ id: 'row-0', name: 'Brushed steel' }, { id: 'row-1', name: 'Canvas' }];
const counter = () => {
  let n = 0;
  return () => `fresh-${(n += 1)}`;
};

describe('pickComponentIds (mask-generation R24)', () => {
  it('mask-generation R24 a component named like a row takes that row id', () => {
    expect(pickComponentIds([{ name: 'Brushed steel' }, { name: 'Canvas' }], existing, counter())).toEqual(['row-0', 'row-1']);
  });

  it('mask-generation R24 case and surrounding spaces are ignored', () => {
    expect(pickComponentIds([{ name: '  brushed STEEL ' }], existing, counter())).toEqual(['row-0']);
  });

  it('mask-generation R24 a name no row has gets a fresh id', () => {
    expect(pickComponentIds([{ name: 'Leather' }], existing, counter())).toEqual(['fresh-1']);
  });

  it('mask-generation R24 a row is taken once: the second component of that name gets a fresh id', () => {
    expect(pickComponentIds([{ name: 'Canvas' }, { name: 'canvas' }], existing, counter())).toEqual(['row-1', 'fresh-1']);
  });

  it('mask-generation R24 rows that share a name are taken in label order', () => {
    const twins = [{ id: 'x', name: 'Wood' }, { id: 'y', name: 'Wood' }];
    expect(pickComponentIds([{ name: 'Wood' }, { name: 'Wood' }, { name: 'Wood' }], twins, counter())).toEqual(['x', 'y', 'fresh-1']);
  });

  it('mask-generation R24 with no rows every component gets a fresh id and the ids of one run never repeat', () => {
    const ids = pickComponentIds([{ name: 'A' }, { name: 'B' }, { name: 'C' }], [], counter());
    expect(new Set(ids).size).toBe(3);
  });
});

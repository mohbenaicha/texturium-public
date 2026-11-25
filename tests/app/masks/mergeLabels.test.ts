import { describe, expect, it } from 'vitest';
import { NONE_LABEL } from '../../../src/materialMasks';
import { mergeLabels } from '../../../src/app/masks/mergeLabels';
import { pickComponentIds } from '../../../src/app/generate/pickComponentIds';

const N = NONE_LABEL;
const SIZE = 4;
const plan = (ids: string[], replaceCurrent = false) => ({ components: ids.map((id) => ({ id, name: id, description: '', location: '' })), replaceCurrent });
const record = (ids: string[], size = SIZE) => ({ size, componentIds: ids, setId: 'old-set' });
const labelsOf = (rows: number[]): Uint8Array => Uint8Array.from(rows);

function ok(result: ReturnType<typeof mergeLabels>) {
  if (!result.ok) throw new Error(`refused: ${result.error}`);
  return result.value;
}

describe('mergeLabels (mask-mode R11 steps 3-5, R13)', () => {
  it('mask-mode R11 with no record the set labels are the result and every untouched texel is 255', () => {
    const setLabels = labelsOf([0, 0, N, N, 0, 1, N, N, N, N, N, N, N, N, N, 1]);
    const result = ok(mergeLabels({ record: null, recordLabels: null, setLabels, plan: plan(['a', 'b']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect([...result.labels]).toEqual([...setLabels]);
    expect(result.componentIds).toEqual(['a', 'b']);
    expect(result.rowsOfSet).toEqual([0, 1]);
  });

  it('mask-mode R11 a texel the set does not touch keeps the record label', () => {
    const recordLabels = labelsOf([0, 0, 1, 1, ...new Array(12).fill(1)]);
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    setLabels[0] = 0; // the set touches texel 0 only, with its component 'c'
    const result = ok(mergeLabels({ record: record(['a', 'b']), recordLabels, setLabels, plan: plan(['c']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect(result.labels[0]).toBe(2); // 'c' is appended as the next free label
    expect([...result.labels.slice(1, 4)]).toEqual([0, 1, 1]);
    expect(result.componentIds).toEqual(['a', 'b', 'c']);
    expect(result.rowsOfSet).toEqual([2]);
  });

  it('mask-mode R11 a set component with a record id re-uses that row and clears its old texels it no longer touches', () => {
    const recordLabels = labelsOf([0, 0, 0, 0, 1, 1, 1, 1, ...new Array(8).fill(1)]);
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    setLabels[0] = 0; // set component 'a' (record label 0) now touches texel 0 only
    const result = ok(mergeLabels({ record: record(['a', 'b']), recordLabels, setLabels, plan: plan(['a']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect(result.rowsOfSet).toEqual([0]);
    expect([...result.labels.slice(0, 4)]).toEqual([0, N, N, N]); // old 'a' texels outside the new reach are no longer masked
    expect(result.labels[4]).toBe(1); // 'b' is not in the set: untouched
    expect(result.componentIds).toEqual(['a', 'b']);
  });

  it('mask-mode R11 re-baking the same set twice gives identical labels and ids (merge by id, no appended copies)', () => {
    const setLabels = labelsOf([0, 1, N, N, 0, 1, N, N, ...new Array(8).fill(N)]);
    const first = ok(mergeLabels({ record: null, recordLabels: null, setLabels, plan: plan(['a', 'b']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    const second = ok(mergeLabels({ record: record(['a', 'b']), recordLabels: first.labels, setLabels, plan: plan(['a', 'b']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect([...second.labels]).toEqual([...first.labels]);
    expect(second.componentIds).toEqual(['a', 'b']);
  });

  it('mask-mode R11 a component with a new id is appended and ids from another set never replace each other', () => {
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    setLabels[5] = 0;
    const result = ok(mergeLabels({ record: record(['old-set#0', 'old-set#1']), recordLabels: new Uint8Array(SIZE * SIZE).fill(0), setLabels, plan: plan(['new-set#0']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect(result.componentIds).toEqual(['old-set#0', 'old-set#1', 'new-set#0']);
    expect(result.labels[5]).toBe(2);
    expect(result.labels[0]).toBe(0);
  });

  it('mask-mode R11 a texel under a hidden triangle keeps its starting label whatever the set says, with a re-used id too', () => {
    const recordLabels = labelsOf([0, 0, 1, 1, ...new Array(12).fill(1)]);
    const hidden = new Uint8Array(SIZE * SIZE);
    hidden[0] = 1;
    hidden[2] = 1;
    const setLabels = new Uint8Array(SIZE * SIZE).fill(0); // the set (component 'a', label 0) touches everything
    const result = ok(mergeLabels({ record: record(['a', 'b']), recordLabels, setLabels, plan: plan(['a']), hiddenTexels: hidden, replaceCurrent: false, size: SIZE }));
    expect(result.labels[0]).toBe(0); // hidden, was 0
    expect(result.labels[2]).toBe(1); // hidden, was 1: not rewritten by 'a', not cleared by the id replacement
    expect(result.labels[1]).toBe(0); // visible texel: the set wrote it
    expect(result.labels[3]).toBe(0);
  });

  it('mask-mode R11 Replace current masks starts from 255 everywhere, hidden texels included, and keeps only the set rows', () => {
    const recordLabels = new Uint8Array(SIZE * SIZE).fill(1);
    const hidden = new Uint8Array(SIZE * SIZE);
    hidden[7] = 1;
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    setLabels[0] = 0;
    const result = ok(mergeLabels({ record: record(['a', 'b']), recordLabels, setLabels, plan: plan(['z'], true), hiddenTexels: hidden, replaceCurrent: true, size: SIZE }));
    expect(result.componentIds).toEqual(['z']);
    expect(result.labels[0]).toBe(0);
    expect(result.labels[7]).toBe(N);
    expect(result.labels.filter((label) => label !== N)).toHaveLength(1);
  });

  it('mask-mode R11 the record labels are nearest-resampled up to the bake size and every label present before is present after', () => {
    const recordLabels = labelsOf([0, 1, 1, 0]); // 2 x 2
    const result = ok(mergeLabels({ record: record(['a', 'b'], 2), recordLabels, setLabels: new Uint8Array(SIZE * SIZE).fill(N), plan: plan(['c']), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
    expect([...result.labels.slice(0, 4)]).toEqual([0, 0, 1, 1]);
    expect(new Set(result.labels)).toEqual(new Set([0, 1]));
  });

  it('mask-mode R13 32 components after the merge are accepted and 33 are refused with the exact text', () => {
    const ids = (count: number, prefix: string) => Array.from({ length: count }, (_, k) => `${prefix}${k}`);
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    const accepted = mergeLabels({ record: record(ids(22, 'r')), recordLabels: new Uint8Array(SIZE * SIZE).fill(0), setLabels, plan: plan(ids(10, 's')), hiddenTexels: null, replaceCurrent: false, size: SIZE });
    expect(accepted.ok && accepted.value.componentIds).toHaveLength(32);
    const refused = mergeLabels({ record: record(ids(23, 'r')), recordLabels: new Uint8Array(SIZE * SIZE).fill(0), setLabels, plan: plan(ids(10, 's')), hiddenTexels: null, replaceCurrent: false, size: SIZE });
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error).toBe('Too many materials: 23 + 10 is more than 32. Turn on Replace current masks.');
  });

  it('mask-mode R13 the refusal counts only record rows the set does not replace', () => {
    const ids = (count: number, prefix: string) => Array.from({ length: count }, (_, k) => `${prefix}${k}`);
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    const result = mergeLabels({ record: record(ids(30, 'r')), recordLabels: new Uint8Array(SIZE * SIZE).fill(0), setLabels, plan: plan(['r0', 'r1', 'r2', 'x0']), hiddenTexels: null, replaceCurrent: false, size: SIZE });
    expect(result.ok && result.value.componentIds).toHaveLength(31);
  });
});

describe('mergeLabels with the ids of pickComponentIds (mask-generation R24)', () => {
  const rows = [{ id: 'wood-row', name: 'Wood' }, { id: 'steel-row', name: 'Steel' }];
  const run = (names: string[]) => {
    const ids = pickComponentIds(names.map((name) => ({ name })), rows, (() => { let n = 0; return () => `fresh-${(n += 1)}`; })());
    const recordLabels = labelsOf([0, 0, 1, 1, ...new Array(12).fill(N)]);
    const setLabels = new Uint8Array(SIZE * SIZE).fill(N);
    setLabels[0] = 0;
    return ok(mergeLabels({ record: record(['wood-row', 'steel-row']), recordLabels, setLabels, plan: plan(ids), hiddenTexels: null, replaceCurrent: false, size: SIZE }));
  };

  it('mask-generation R24 a second run that names an existing row adds no row', () => {
    expect(run(['Wood']).componentIds).toEqual(['wood-row', 'steel-row']);
  });

  it('mask-generation R24 a second run that names a new material adds one row', () => {
    expect(run(['Leather']).componentIds).toEqual(['wood-row', 'steel-row', 'fresh-1']);
  });
});

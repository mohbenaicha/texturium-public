import { describe, expect, it } from 'vitest';
import {
  FieldProblem,
  isRawRecord,
  readBlobKey,
  readChoice,
  readCount,
  readDuration,
  readList,
  readNonEmptyText,
  readNumber,
  readObject,
  readOptional,
  readText,
  readTimestamp,
} from '../../../src/projects/records/fieldReaders';

const problemPath = (read: () => unknown): string | undefined => {
  try {
    read();
  } catch (error) {
    return error instanceof FieldProblem ? error.fieldPath : undefined;
  }
  return undefined;
};

describe('FieldProblem', () => {
  it('projects R3 names the field in its path and in its message', () => {
    const problem = new FieldProblem('mesh.id');
    expect(problem.fieldPath).toBe('mesh.id');
    expect(problem.message).toContain('"mesh.id"');
    expect(problem).toBeInstanceOf(Error);
  });
});

describe('isRawRecord and readObject', () => {
  it('projects R3 a plain object is a record; null, an array and a primitive are not', () => {
    expect(isRawRecord({})).toBe(true);
    for (const other of [null, [], [1], 'text', 4, undefined, true]) expect(isRawRecord(other)).toBe(false);
  });

  it('projects R3 readObject returns the same object, and refuses anything else naming the path', () => {
    const value = { a: 1 };
    expect(readObject(value, 'mesh')).toBe(value);
    expect(problemPath(() => readObject([], 'mesh'))).toBe('mesh');
    expect(problemPath(() => readObject(null, 'x.y'))).toBe('x.y');
  });
});

describe('text readers', () => {
  it('projects R3 readText keeps any string including empty, and refuses non-strings', () => {
    expect(readText('', 'p')).toBe('');
    expect(readText('abc', 'p')).toBe('abc');
    for (const bad of [undefined, null, 5, {}, ['a']]) expect(problemPath(() => readText(bad, 'name'))).toBe('name');
  });

  it('projects R3 readNonEmptyText also refuses the empty string', () => {
    expect(readNonEmptyText('x', 'id')).toBe('x');
    for (const bad of ['', undefined, 0]) expect(problemPath(() => readNonEmptyText(bad, 'id'))).toBe('id');
  });

  it('projects R3 readTimestamp accepts ISO times and refuses text that is not a date', () => {
    expect(readTimestamp('2026-10-18T09:30:00.000Z', 't')).toBe('2026-10-18T09:30:00.000Z');
    for (const bad of ['yesterday', '', 1760000000000, null]) expect(problemPath(() => readTimestamp(bad, 'createdAt'))).toBe('createdAt');
  });

  it('projects R3 readBlobKey accepts a relative path and refuses unsafe keys', () => {
    expect(readBlobKey('textures/a.png', 'k')).toBe('textures/a.png');
    for (const bad of ['', '/abs', '../up', 'a/../b', 'a//b', 'a\\b', 'C:file', 'a/./b', 3]) expect(problemPath(() => readBlobKey(bad, 'modelBlobKey')), String(bad)).toBe('modelBlobKey');
  });
});

describe('number readers', () => {
  it('projects R3 readCount accepts whole numbers from the minimum up and refuses fractions, negatives and non-numbers', () => {
    expect(readCount(0, 'n')).toBe(0);
    expect(readCount(7, 'n')).toBe(7);
    expect(readCount(1, 'n', 1)).toBe(1);
    expect(problemPath(() => readCount(0, 'width', 1))).toBe('width');
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '3', null]) expect(problemPath(() => readCount(bad, 'n'))).toBe('n');
  });

  it('projects R3 readDuration accepts zero and positive finite numbers, fractions included', () => {
    expect(readDuration(0, 'ms')).toBe(0);
    expect(readDuration(840.5, 'ms')).toBe(840.5);
    for (const bad of [-0.1, Number.NaN, Number.POSITIVE_INFINITY, '1']) expect(problemPath(() => readDuration(bad, 'ms'))).toBe('ms');
  });

  it('projects R3 readNumber accepts any finite number, negatives included, and refuses NaN, infinity and strings', () => {
    expect(readNumber(-2.5, 'x')).toBe(-2.5);
    for (const bad of [Number.NaN, Number.NEGATIVE_INFINITY, '1', undefined]) expect(problemPath(() => readNumber(bad, 'x'))).toBe('x');
  });
});

describe('readChoice', () => {
  it('projects R3 returns the allowed option that equals the value, for strings and numbers', () => {
    expect(readChoice('srgb', 'c', ['srgb', 'linear'] as const)).toBe('srgb');
    expect(readChoice(2048, 'r', [1024, 2048] as const)).toBe(2048);
  });

  it('projects R3 refuses a value that is not listed, including one of the wrong type', () => {
    expect(problemPath(() => readChoice('2048', 'resolution', [1024, 2048] as const))).toBe('resolution');
    expect(problemPath(() => readChoice('rough ', 'channel', ['rough'] as const))).toBe('channel');
    expect(problemPath(() => readChoice(undefined, 'channel', ['rough'] as const))).toBe('channel');
  });
});

describe('readList and readOptional', () => {
  it('projects R3 readList reads every item and gives each reader its indexed path', () => {
    const paths: string[] = [];
    const items = readList(['a', 'b'], 'setIds', (item, itemPath) => {
      paths.push(itemPath);
      return readNonEmptyText(item, itemPath);
    });
    expect(items).toEqual(['a', 'b']);
    expect(paths).toEqual(['setIds[0]', 'setIds[1]']);
  });

  it('projects R3 readList accepts an empty list, refuses a non-list, and names the bad item', () => {
    expect(readList([], 'l', readText)).toEqual([]);
    expect(problemPath(() => readList('abc', 'textures', readText))).toBe('textures');
    expect(problemPath(() => readList(['ok', 3], 'setIds', readText))).toBe('setIds[1]');
  });

  it('projects R3 readList does not skip the holes of a sparse array', () => {
    const sparse = ['a', , 'c'];
    expect(problemPath(() => readList(sparse, 'setIds', readText))).toBe('setIds[1]');
  });

  it('projects R3 readOptional gives undefined for undefined without reading, reads anything else, and does not accept null as absent', () => {
    expect(readOptional(undefined, () => 'read')).toBeUndefined();
    expect(readOptional('x', (value) => `${String(value)}!`)).toBe('x!');
    expect(problemPath(() => readOptional(null, (value) => readText(value, 'activeSetId')))).toBe('activeSetId');
  });
});

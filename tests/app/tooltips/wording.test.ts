import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}

const ALL = sourceFiles(SRC);
const TSX = ALL.filter((file) => file.endsWith('.tsx'));
const TABLES = ALL.filter((file) => /(Tooltips|Descriptions)\.ts$/.test(file));
const rel = (file: string): string => relative(SRC, file).replace(/\\/g, '/');

/** The words of a tooltip written as a plain string at a call site: `hint="…"`, `tip="…"` (a JSX string attribute). */
const inlineWords = (text: string): string[] => [...text.matchAll(/\b(?:hint|tip)="([^"]+ [^"]*)"/g)].map((match) => match[1] ?? ''); // two words or more: a one-word `tip="height"` is a key of the paint table
/** The words of a word table: every string value after a `key:` in a `*Tooltips.ts` or `*Descriptions.ts` file. */
const tableWords = (text: string): string[] => [...text.matchAll(/^\s*\w+:\s*(['"])(.+)\1,?\s*$/gm)].map((match) => match[2] ?? '');

describe('app tooltips R2 no native title', () => {
  it('app tooltips R2 no DOM element in src/ sets the browser title attribute', () => {
    const offenders = TSX.filter((file) => /<(?:button|div|span|a|img|input|label|p|h[1-6]|li|section|figure|figcaption|svg)\b[^>]*?\stitle=/.test(readFileSync(file, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });
});

describe('app tooltips R5 wording', () => {
  const words = [
    ...TSX.flatMap((file) => inlineWords(readFileSync(file, 'utf8')).map((text) => ({ file: rel(file), text }))),
    ...TABLES.flatMap((file) => tableWords(readFileSync(file, 'utf8')).map((text) => ({ file: rel(file), text }))),
  ];

  it('app tooltips R5 the wording tables and the call sites hold tooltip sentences to check', () => {
    expect(TABLES.length).toBeGreaterThanOrEqual(4);
    expect(words.length).toBeGreaterThan(60);
  });

  it('app tooltips R5 no tooltip sentence is longer than 140 characters', () => {
    expect(words.filter(({ text }) => text.length > 140).map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });

  it('app tooltips R5 every tooltip sentence is a sentence: it starts with a capital letter and ends with a full stop', () => {
    expect(words.filter(({ text }) => !/^[A-Z].*[.]$/.test(text)).map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
  });
});

describe('app tooltips R6 where the words live', () => {
  it('app tooltips R6 a file holds at most three tooltip sentences inline; more go to a <area>Tooltips.ts table', () => {
    const crowded = TSX.map((file) => ({ file: rel(file), count: inlineWords(readFileSync(file, 'utf8')).length })).filter(({ count }) => count > 3);
    expect(crowded).toEqual([]);
  });
});

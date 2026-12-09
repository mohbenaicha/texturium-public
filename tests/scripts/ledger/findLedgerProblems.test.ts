import { describe, expect, it } from 'vitest';
import { findLedgerProblems, fingerprintCode } from '../../../scripts/ledger/findLedgerProblems';
import type { LedgerRowRecord } from '../../../scripts/ledger/readLedgerRows';

const row = (change: Partial<LedgerRowRecord> = {}): LedgerRowRecord => ({
  ledger: 'specs/x/ledger.md', key: 'src/a.ts#run', requirement: 'R1', time: 'O(1)', space: 'O(1)', test: 't',
  fingerprint: 'aaaaaaaa', ownCheck: '', sonnetReview: '', ...change,
});
const current = new Map([['src/a.ts#run', 'aaaaaaaa']]);

describe('tooling/ledger-check findLedgerProblems', () => {
  it('R7 reports a required function with no row and offers a ready row', () => {
    expect(findLedgerProblems({ rows: [], current, required: ['src/a.ts#run'] })).toEqual([
      'no row: src/a.ts#run\n  | `src/a.ts#run` | | | | | aaaaaaaa | | |',
    ]);
  });

  it('R7 accepts a required function that has a complete current row', () => {
    expect(findLedgerProblems({ rows: [row()], current, required: ['src/a.ts#run'] })).toEqual([]);
  });

  it('R8 reports an out-of-date fingerprint even when nothing is required', () => {
    expect(findLedgerProblems({ rows: [row({ fingerprint: 'bbbbbbbb' })], current, required: [] })).toEqual([
      'out of date: src/a.ts#run in specs/x/ledger.md says bbbbbbbb, code is aaaaaaaa',
    ]);
  });

  it('R9 reports a row whose function is gone', () => {
    expect(findLedgerProblems({ rows: [row({ key: 'src/a.ts#gone' })], current, required: [] })).toEqual([
      'leftover row: src/a.ts#gone in specs/x/ledger.md',
    ]);
  });

  it('R10 reports two rows with one key', () => {
    expect(findLedgerProblems({ rows: [row(), row({ ledger: 'specs/y/ledger.md' })], current, required: [] })).toEqual([
      'duplicate row: src/a.ts#run in specs/x/ledger.md, specs/y/ledger.md',
    ]);
  });

  it('R11 names the empty cells but does not require the two review columns', () => {
    expect(findLedgerProblems({ rows: [row({ time: '', test: '' })], current, required: [] })).toEqual([
      'incomplete row: src/a.ts#run in specs/x/ledger.md is missing time, test',
    ]);
  });

  it('R8 fingerprints are 8 hex characters and follow the code', () => {
    expect(fingerprintCode('a')).toMatch(/^[0-9a-f]{8}$/);
    expect(fingerprintCode('a')).not.toBe(fingerprintCode('b'));
  });
});

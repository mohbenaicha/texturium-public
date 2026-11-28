// Ledger rows against the code's functions: the problem lines (tooling/ledger-check R7-R11).
import { createHash } from 'node:crypto';
import type { LedgerRowRecord } from './readLedgerRows.ts';

export interface LedgerComparison {
  rows: readonly LedgerRowRecord[];
  /** Key to fingerprint, for every function read. */
  current: ReadonlyMap<string, string>;
  /** Keys of new and changed functions. */
  required: readonly string[];
}

const NEEDED_CELLS = ['requirement', 'time', 'space', 'test'] as const;

export const fingerprintCode = (code: string): string => createHash('sha256').update(code).digest('hex').slice(0, 8);

function findRowProblems(row: LedgerRowRecord, fingerprint: string | undefined): string[] {
  const where = `${row.key} in ${row.ledger}`;
  if (fingerprint === undefined) return [`leftover row: ${where}`];
  const empty = NEEDED_CELLS.filter((cell) => row[cell] === '');
  return [
    ...(row.fingerprint === fingerprint ? [] : [`out of date: ${where} says ${row.fingerprint}, code is ${fingerprint}`]),
    ...(empty.length === 0 ? [] : [`incomplete row: ${where} is missing ${empty.join(', ')}`]),
  ];
}

export function findLedgerProblems({ rows, current, required }: LedgerComparison): string[] {
  const ledgersByKey = new Map<string, string[]>();
  for (const row of rows) {
    const ledgers = ledgersByKey.get(row.key);
    if (ledgers) ledgers.push(row.ledger);
    else ledgersByKey.set(row.key, [row.ledger]);
  }
  const duplicates = [...ledgersByKey]
    .filter(([, ledgers]) => ledgers.length > 1)
    .map(([key, ledgers]) => `duplicate row: ${key} in ${ledgers.join(', ')}`);
  const missing = required
    .filter((key) => !ledgersByKey.has(key))
    .map((key) => `no row: ${key}\n  | \`${key}\` | | | | | ${current.get(key)} | | |`);
  return [...duplicates, ...rows.flatMap((row) => findRowProblems(row, current.get(row.key))), ...missing];
}

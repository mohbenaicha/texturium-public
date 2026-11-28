// Reads the ledgers and the sources and returns what the check found (tooling/ledger-check R6-R12).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findLedgerProblems, fingerprintCode } from './findLedgerProblems.ts';
import { listScriptFunctions } from './listScriptFunctions.ts';
import { listShaderFunctions } from './listShaderFunctions.ts';
import { readChangedSources } from './readChangedSources.ts';
import { readLedgerRows, type LedgerRowRecord } from './readLedgerRows.ts';

export interface LedgerCheckResult {
  problems: string[];
  awaitingOwnCheck: number;
  awaitingReview: number;
}

const isUnticked = (cell: string): boolean => cell === '' || cell === '☐';

function fingerprintFunctions(file: string, source: string): Map<string, string> {
  const functions = file.endsWith('.glsl') ? listShaderFunctions(source) : listScriptFunctions(source, file);
  return new Map(functions.map(({ name, code }) => [name, fingerprintCode(code)]));
}

/** Read from disk, so ledgers count even though git ignores them. */
function readLedgers(repoRoot: string): LedgerRowRecord[] {
  const specs = path.join(repoRoot, 'specs');
  if (!existsSync(specs)) return [];
  return readdirSync(specs, { recursive: true, encoding: 'utf8' })
    .filter((name) => path.basename(name) === 'ledger.md')
    .sort()
    .flatMap((name) => {
      const ledger = `specs/${name.replaceAll('\\', '/')}`;
      return readLedgerRows(readFileSync(path.join(repoRoot, ledger), 'utf8'), ledger);
    });
}

export function runLedgerCheck({ repoRoot, base }: { repoRoot: string; base: string }): LedgerCheckResult {
  const rows = readLedgers(repoRoot);
  const current = new Map<string, string>();
  const read = new Set<string>();
  const required: string[] = [];
  const record = (file: string, functions: ReadonlyMap<string, string>): void => {
    read.add(file);
    for (const [name, fingerprint] of functions) current.set(`${file}#${name}`, fingerprint);
  };

  for (const source of readChangedSources(repoRoot, base)) {
    const now = fingerprintFunctions(source.path, source.current);
    const before = source.previous === null ? new Map<string, string>() : fingerprintFunctions(source.path, source.previous);
    record(source.path, now);
    for (const [name, fingerprint] of now) {
      if (before.get(name) !== fingerprint) required.push(`${source.path}#${name}`);
    }
  }
  for (const row of rows) {
    const file = row.key.slice(0, row.key.indexOf('#'));
    if (read.has(file) || !existsSync(path.join(repoRoot, file))) continue;
    record(file, fingerprintFunctions(file, readFileSync(path.join(repoRoot, file), 'utf8').replace(/\r\n/g, '\n')));
  }
  return {
    problems: findLedgerProblems({ rows, current, required: required.sort() }),
    awaitingOwnCheck: rows.filter((row) => isUnticked(row.ownCheck)).length,
    awaitingReview: rows.filter((row) => isUnticked(row.sonnetReview)).length,
  };
}

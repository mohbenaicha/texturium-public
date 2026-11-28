import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runLedgerCheck } from '../../../scripts/ledger/runLedgerCheck';

let root = '';
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: root, stdio: 'pipe' });
function write(relativePath: string, text: string): void {
  const full = path.join(root, relativePath);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}
const commitAll = () => {
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
};
const missing = () => runLedgerCheck({ repoRoot: root, base: 'HEAD' }).problems.map((p) => p.split('\n')[0]);

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'ledger-check-'));
  git('init', '-q');
  write('.gitignore', 'src/ignored.ts\n');
  write('src/a.ts', 'export function kept() { return 1; }\nexport function edited() { return 1; }\n');
  commitAll();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('tooling/ledger-check runLedgerCheck', () => {
  it('R6 asks for rows for edited and added functions only, staged or not', () => {
    write('src/a.ts', 'export function kept() { return 1; }\nexport function edited() { return 2; }\n');
    write('scripts/staged.ts', 'export function staged() {}\n');
    git('add', 'scripts/staged.ts');
    write('src/new.glsl', 'void main(){}\n');
    expect(missing()).toEqual(['no row: scripts/staged.ts#staged', 'no row: src/a.ts#edited', 'no row: src/new.glsl#main']);
  });

  it('R6 skips tests, declarations, ignored files and line-ending changes', () => {
    write('tests/a.test.ts', 'function t() {}\n');
    write('src/types.d.ts', 'declare function d(): void;\n');
    write('src/ignored.ts', 'export function i() {}\n');
    write('src/a.ts', '// note\r\nexport function kept() { return 1; }\r\nexport function edited() { return 1; }\r\n');
    expect(missing()).toEqual([]);
  });

  it('R6 treats a file moved in from outside the source files as new', () => {
    write('tools/moved.ts', 'export function outside() { return 1; }\n');
    write('src/b.test.ts', 'export function wasTest() { return 2; }\n');
    commitAll();
    git('mv', 'tools/moved.ts', 'src/moved.ts');
    git('mv', 'src/b.test.ts', 'src/b.ts');
    expect(missing()).toEqual(['no row: src/b.ts#wasTest', 'no row: src/moved.ts#outside']);
  });

  it('R6 ignores line endings inside a multi-line literal', () => {
    write('src/c.ts', 'export function text() { return `x\ny`; }\n');
    commitAll();
    write('src/c.ts', 'export function text() { return `x\r\ny`; }\r\n');
    expect(missing()).toEqual([]);
  });

  it('R6 compares a renamed file with its old path', () => {
    git('mv', 'src/a.ts', 'src/b.ts');
    expect(missing()).toEqual([]);
  });

  it('R6 still asks for a row after the change is committed, against a fixed base', () => {
    const base = git('rev-parse', 'HEAD').toString().trim();
    write('src/c.ts', 'export function late() {}\n');
    commitAll();
    expect(runLedgerCheck({ repoRoot: root, base }).problems.map((p) => p.split('\n')[0])).toEqual(['no row: src/c.ts#late']);
  });

  it('R8 and R9 check existing rows after the change is committed', () => {
    write('specs/x/ledger.md', '| `src/a.ts#kept` | R1 | O(1) | O(1) | t | 00000000 | | |\n| `src/z.ts#gone` | R1 | O(1) | O(1) | t | 00000000 | | |\n');
    expect(missing()).toEqual([
      expect.stringContaining('out of date: src/a.ts#kept'),
      'leftover row: src/z.ts#gone in specs/x/ledger.md',
    ]);
  });

  it('R7 accepts the ready row once it is filled in, and R12 counts unticked rows', () => {
    write('src/c.ts', 'export function added() {}\n');
    const ready = runLedgerCheck({ repoRoot: root, base: 'HEAD' }).problems[0]!.split('\n')[1]!.trim();
    const fingerprint = ready.split('|')[6]!.trim();
    write('specs/x/ledger.md', `| \`src/c.ts#added\` | R1 | O(1) | O(1) | t | ${fingerprint} | done | |\n`);
    expect(runLedgerCheck({ repoRoot: root, base: 'HEAD' })).toEqual({ problems: [], awaitingOwnCheck: 0, awaitingReview: 1 });
  });

  it('R12 throws on an unknown base instead of passing', () => {
    expect(() => runLedgerCheck({ repoRoot: root, base: 'no-such-ref' })).toThrow(/no-such-ref/);
  });
});

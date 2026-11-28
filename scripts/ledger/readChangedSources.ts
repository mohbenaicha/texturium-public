// The source files that differ from a base commit, with their old and new text (tooling/ledger-check R6, R12).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface ChangedSourceRecord {
  path: string;
  current: string;
  /** Null for a file the base does not have. */
  previous: string | null;
}

export const isSourcePath = (file: string): boolean =>
  /^(src|scripts)\/.+\.(ts|tsx|js|mjs|glsl)$/.test(file) && !file.endsWith('.d.ts') && !/\.(test|spec)\./.test(file);

const unifyLineEndings = (text: string): string => text.replace(/\r\n/g, '\n');

export function readChangedSources(repoRoot: string, base: string): ChangedSourceRecord[] {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  } catch {
    throw new Error(`unknown base ref: ${base}`);
  }
  const read = (file: string, oldPath: string | null): ChangedSourceRecord => ({
    path: file,
    current: unifyLineEndings(readFileSync(path.join(repoRoot, file), 'utf8')),
    previous: oldPath === null ? null : unifyLineEndings(git('show', `${base}:${oldPath}`)),
  });

  const changed: ChangedSourceRecord[] = [];
  const fields = git('diff', '--name-status', '-M', '-z', base, '--').split('\0');
  for (let at = 0; fields[at]; ) {
    const status = fields[at]![0];
    const oldPath = fields[at + 1]!;
    const newPath = status === 'R' ? fields[at + 2]! : oldPath;
    at += status === 'R' ? 3 : 2;
    // A file arriving from outside the source files (a test, another folder) is new code.
    const isNew = status === 'A' || !isSourcePath(oldPath);
    if (status !== 'D' && isSourcePath(newPath)) changed.push(read(newPath, isNew ? null : oldPath));
  }
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0');
  return [...changed, ...untracked.filter(isSourcePath).map((file) => read(file, null))];
}

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listImportSpecifiers, resolveImport } from '../../../scripts/split/importGraph';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const aliases = { '@shared': path.join(repoRoot, 'src'), '@mat': path.join(repoRoot, 'src', 'materialgen') };
const SOURCE = /\.(ts|tsx)$/;

function readPathList(listFile: string): string[] {
  return readFileSync(path.join(repoRoot, 'mirror', 'pbrtopia', listFile), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

const covers = (paths: string[], file: string): boolean => paths.some((entry) => file === entry || file.startsWith(`${entry}/`));

function listKeptFiles(): string[] {
  const include = readPathList('include.txt');
  const exclude = readPathList('exclude.txt');
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n')
    .filter((file) => file !== '' && covers(include, file) && !covers(exclude, file));
}

describe('app/mirror R2 what the mirror holds', () => {
  it('R2 every import of a kept source or test file lands on a file the mirror keeps', () => {
    const kept = new Set(listKeptFiles());
    const missing: string[] = [];
    for (const file of kept) {
      if (!SOURCE.test(file) || !file.startsWith('src/') && !file.startsWith('tests/')) continue;
      const absolute = path.join(repoRoot, file);
      for (const specifier of listImportSpecifiers(readFileSync(absolute, 'utf8'), absolute)) {
        const resolved = resolveImport(specifier, absolute, aliases);
        if (resolved.kind !== 'file') continue;
        const target = path.relative(repoRoot, resolved.file).split(path.sep).join('/');
        if (target.startsWith('src/') || target.startsWith('tests/')) {
          if (!kept.has(target)) missing.push(`${file} imports ${specifier} -> ${target}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

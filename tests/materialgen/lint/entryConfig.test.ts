import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import entryConfig from '../../../src/materialgen/entry/vite.config';

const repoRoot = path.resolve(__dirname, '../../..');
const entryDir = path.join(repoRoot, 'src/materialgen/entry');
const scripts = (JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

describe('materialgen/app R2 the entry folder and the root scripts', () => {
  it('R2 the entry folder holds index.html, vite.config.ts and main.tsx and nothing else', () => {
    expect(readdirSync(entryDir).sort()).toEqual(['index.html', 'main.tsx', 'vite.config.ts']);
  });

  it('R2 the root package.json has dev:mat and build:mat, and the existing scripts are still there', () => {
    expect(scripts['dev:mat']).toContain('src/materialgen/entry/vite.config.ts');
    expect(scripts['build:mat']).toContain('src/materialgen/entry/vite.config.ts');
    for (const name of ['dev', 'build', 'test', 'lint', 'typecheck']) expect(scripts[name], name).toBeTruthy();
  });

  it('R2 the build writes to builds/web/material, which is git-ignored (app/builds R1)', () => {
    expect(entryConfig.build?.outDir).toBe(path.join(repoRoot, 'builds', 'web', 'material'));
    expect(readFileSync(path.join(repoRoot, '.gitignore'), 'utf8').split(/\r?\n/)).toContain('builds/');
  });

  it('R2 the config sets root, envDir, publicDir and build.outDir explicitly', () => {
    expect(entryConfig.root).toBe(entryDir);
    expect(entryConfig.envDir).toBe(repoRoot);
    expect(entryConfig.publicDir).toBe(path.join(repoRoot, 'public'));
    expect(entryConfig.build?.outDir).toBeDefined();
  });

  it('R2 nothing is added to the repo root for the material app', () => {
    const rootNames = readdirSync(repoRoot);
    for (const name of rootNames) expect(name, name).not.toMatch(/material|^mat[-.]/i);
  });
});

describe('materialgen/app R5 HDRI files and the origin policy', () => {
  it('R5 the public folder served by the entry holds the HDRI files, and is resolved from the @shared alias, not a ../../public path', () => {
    const alias = entryConfig.resolve?.alias as Record<string, string>;
    expect(entryConfig.publicDir).toBe(path.resolve(alias['@shared']!, '../public'));
    expect(readdirSync(path.join(repoRoot, 'public/hdri')).filter((name) => name.endsWith('.hdr')).length).toBeGreaterThan(0);
    expect(readFileSync(path.join(entryDir, 'vite.config.ts'), 'utf8')).not.toContain('../../public');
  });

  it('R5 the entry page loads no script, style or font from another origin', () => {
    const html = readFileSync(path.join(entryDir, 'index.html'), 'utf8');
    expect(existsSync(path.join(entryDir, 'index.html'))).toBe(true);
    expect(html).not.toMatch(/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i);
  });
});

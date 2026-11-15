import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import materialConfig from '../../../src/materialgen/entry/vite.config';
import projectionConfig from '../../../vite.config';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(repoRoot, file), 'utf8');

describe('where builds go (builds R1)', () => {
  it('R1 the projection site builds into builds/web/projection and the material site into builds/web/material', () => {
    expect(path.resolve(repoRoot, projectionConfig.build?.outDir ?? '')).toBe(path.join(repoRoot, 'builds', 'web', 'projection'));
    expect(materialConfig.build?.outDir).toBe(path.join(repoRoot, 'builds', 'web', 'material'));
  });

  it('R1 each Tauri config serves its own site from builds/web', () => {
    expect(JSON.parse(read('src-tauri/tauri.conf.json')).build.frontendDist).toBe('../builds/web/projection');
    expect(JSON.parse(read('src-tauri/tauri.mat.conf.json')).build.frontendDist).toBe('../builds/web/material');
  });

  it('R6 the main window of each exe lets Ctrl + plus, minus, 0 and wheel scale the UI', () => {
    for (const file of ['src-tauri/tauri.conf.json', 'src-tauri/tauri.mat.conf.json']) {
      const main = JSON.parse(read(file)).app.windows.find((window: { label: string }) => window.label === 'main');
      expect(main.zoomHotkeysEnabled, file).toBe(true);
    }
  });

  it('R1 builds/ is git-ignored and dist/ and dist-mat/ are not used any more', () => {
    const lines = read('.gitignore').split(/\r?\n/);
    expect(lines).toContain('builds/');
    expect(lines).not.toContain('dist/');
    expect(lines).not.toContain('dist-mat/');
  });

  it('R2 package.json has build:all', () => {
    expect(JSON.parse(read('package.json')).scripts['build:all']).toContain('scripts/build/buildAll.ts');
  });
});

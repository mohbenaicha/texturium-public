import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planBuild, type BuildStep } from '../../../scripts/build/planBuild';

const root = path.resolve('/repo');
const names = (steps: BuildStep[]) => steps.map((step) => step.name);
const find = (steps: BuildStep[], name: string) => steps.find((step) => step.name === name);

describe('the build plan (builds R2, R3, R4)', () => {
  it('R2 the projection target type-checks once, builds its site, builds its exe, copies it and sets its integrity level, in that order', () => {
    expect(names(planBuild('projection', root))).toEqual(['typecheck', 'web projection', 'exe projection', 'copy projection', 'integrity projection']);
  });

  it('R2 the material target builds only the material app', () => {
    expect(names(planBuild('material', root))).toEqual(['typecheck', 'web material', 'exe material', 'copy material', 'integrity material']);
  });

  it('R2 the all target type-checks once and then builds each app in turn', () => {
    expect(names(planBuild('all', root))).toEqual([
      'typecheck',
      'web projection', 'exe projection', 'copy projection', 'integrity projection',
      'web material', 'exe material', 'copy material', 'integrity material',
    ]);
  });

  it('R3 the material exe uses the material Tauri config and both exes override beforeBuildCommand to nothing', () => {
    const steps = planBuild('all', root);
    const material = find(steps, 'exe material');
    const projection = find(steps, 'exe projection');
    expect(material?.kind === 'run' && material.args.join(' ')).toContain('tauri.mat.conf.json');
    expect(projection?.kind === 'run' && projection.args.join(' ')).not.toContain('tauri.mat.conf.json');
    for (const step of [material, projection]) {
      expect(step?.kind === 'run' && step.args.join(' ')).toContain('"beforeBuildCommand":""');
    }
  });

  it('R3 the site builds use each app\'s own Vite config', () => {
    const steps = planBuild('all', root);
    const material = find(steps, 'web material');
    const projection = find(steps, 'web projection');
    expect(material?.kind === 'run' && material.args.join(' ')).toContain(path.join('src', 'materialgen', 'entry', 'vite.config.ts'));
    expect(projection?.kind === 'run' && projection.args.join(' ')).not.toContain('--config');
  });

  it('R1 each exe is copied to builds/executable under its own name', () => {
    const steps = planBuild('all', root);
    const release = path.join(root, 'src-tauri', 'target', 'release', 'texturium.exe');
    expect(find(steps, 'copy projection')).toMatchObject({ kind: 'copy', from: release, to: path.join(root, 'builds', 'executable', 'Texturium.exe') });
    expect(find(steps, 'copy material')).toMatchObject({ kind: 'copy', from: release, to: path.join(root, 'builds', 'executable', 'Texturium Materials.exe') });
  });

  it('R4 the integrity level is set to Medium on the copied exe, and the copy comes first', () => {
    const steps = planBuild('material', root);
    const integrity = find(steps, 'integrity material');
    expect(integrity).toMatchObject({ kind: 'run', command: 'icacls', args: [path.join(root, 'builds', 'executable', 'Texturium Materials.exe'), '/setintegritylevel', 'M'] });
    expect(names(steps).indexOf('copy material')).toBeLessThan(names(steps).indexOf('integrity material'));
  });

  it('R3 cargo gets a temp folder inside the repo build cache, not the system one', () => {
    const exe = find(planBuild('projection', root), 'exe projection');
    expect(exe?.kind === 'run' && exe.env?.TMP).toBe(path.join(root, 'src-tauri', 'target', 'tmp'));
    expect(exe?.kind === 'run' && exe.env?.TEMP).toBe(path.join(root, 'src-tauri', 'target', 'tmp'));
  });
});

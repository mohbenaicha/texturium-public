import path from 'node:path';

export type BuildTarget = 'projection' | 'material' | 'all';

export type BuildStep =
  | { kind: 'run'; name: string; command: string; args: string[]; cwd: string; env?: Record<string, string | undefined>; shell?: boolean }
  | { kind: 'copy'; name: string; from: string; to: string };

interface AppBuild {
  id: 'projection' | 'material';
  exeName: string;
  viteArgs: string[]; // after the vite binary
  tauriConfig: string | null; // merged over tauri.conf.json
}

const APPS: AppBuild[] = [
  { id: 'projection', exeName: 'Texturium.exe', viteArgs: ['build'], tauriConfig: null },
  { id: 'material', exeName: 'Texturium Materials.exe', viteArgs: ['build', '--config', path.join('src', 'materialgen', 'entry', 'vite.config.ts')], tauriConfig: 'tauri.mat.conf.json' },
];

// The web build is run by this plan, so the Tauri config's own beforeBuildCommand must do nothing (builds R3).
const NO_BEFORE_BUILD = '{"build":{"beforeBuildCommand":""}}';

/** Builds R2, R3, R4: the ordered steps for a target: type check once, then per app its site, its exe, the copy into builds/executable and the integrity level. */
export function planBuild(target: BuildTarget, repoRoot: string): BuildStep[] {
  const node = process.execPath;
  const tauriCli = path.join(repoRoot, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  const cargoTemp = path.join(repoRoot, 'src-tauri', 'target', 'tmp');
  const release = path.join(repoRoot, 'src-tauri', 'target', 'release', 'texturium.exe');

  const steps: BuildStep[] = [
    { kind: 'run', name: 'typecheck', command: node, args: [path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], cwd: repoRoot },
  ];
  for (const app of APPS.filter((candidate) => target === 'all' || candidate.id === target)) {
    const tauriArgs = ['build', '--no-bundle', ...(app.tauriConfig === null ? [] : ['--config', app.tauriConfig]), '--config', NO_BEFORE_BUILD];
    const exe = path.join(repoRoot, 'builds', 'executable', app.exeName);
    steps.push(
      { kind: 'run', name: `web ${app.id}`, command: node, args: [path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js'), ...app.viteArgs], cwd: repoRoot },
      { kind: 'run', name: `exe ${app.id}`, command: node, args: [tauriCli, ...tauriArgs], cwd: path.join(repoRoot, 'src-tauri'), env: { TMP: cargoTemp, TEMP: cargoTemp, CARGO_PROFILE_DEV_DEBUG: 'false' } },
      { kind: 'copy', name: `copy ${app.id}`, from: release, to: exe },
      { kind: 'run', name: `integrity ${app.id}`, command: 'icacls', args: [exe, '/setintegritylevel', 'M'], cwd: repoRoot },
    );
  }
  return steps;
}

import path from 'node:path';
import type { BuildStep } from '../build/planBuild.ts';

export type DeployTarget = 'projection' | 'material';

export type DeployPlan = { ok: true; steps: BuildStep[] } | { ok: false; message: string };

interface Site {
  project: string; // the Cloudflare Pages project
  viteArgs: string[]; // after the vite binary
}

const SITES: Record<DeployTarget, Site> = {
  projection: { project: 'texturium', viteArgs: ['build'] },
  material: { project: 'pbrtopia', viteArgs: ['build', '--config', path.join('src', 'materialgen', 'entry', 'vite.config.ts')] },
};

const PRODUCTION_BRANCH = 'main';
const TOKEN_VARIABLE = 'CLOUDFLARE_API_TOKEN_PT';
const ACCOUNT_VARIABLE = 'CLOUDFLARE_ACCOUNT_ID_PT';

/** Deploy R1-R4: the ordered steps that build one site and upload it to its Pages project, with the credentials mapped to Wrangler's variable names. */
export function planDeploy(target: DeployTarget, repoRoot: string, env: Record<string, string | undefined>): DeployPlan {
  const missing = [TOKEN_VARIABLE, ACCOUNT_VARIABLE].filter((name) => (env[name] ?? '') === '');
  if (missing.length > 0) return { ok: false, message: `Missing ${missing.join(' and ')}. Set it as a user environment variable and open a new terminal.` };

  const site = SITES[target];
  const node = process.execPath;
  const wranglerEnv = {
    CF_API_KEY: undefined,
    CF_EMAIL: undefined,
    CF_ACCOUNT_ID: undefined,
    CLOUDFLARE_API_KEY: undefined,
    CLOUDFLARE_EMAIL: undefined,
    CLOUDFLARE_API_TOKEN: env[TOKEN_VARIABLE] ?? '',
    CLOUDFLARE_ACCOUNT_ID: env[ACCOUNT_VARIABLE] ?? '',
  };
  const output = path.join(repoRoot, 'builds', 'web', target);

  return {
    ok: true,
    steps: [
      { kind: 'run', name: 'typecheck', command: node, args: [path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], cwd: repoRoot },
      { kind: 'run', name: `web ${target}`, command: node, args: [path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js'), ...site.viteArgs], cwd: repoRoot },
      {
        kind: 'run',
        name: `upload ${site.project}`,
        command: 'npx',
        args: ['--yes', 'wrangler@4', 'pages', 'deploy', output, '--project-name', site.project, '--branch', PRODUCTION_BRANCH, '--commit-dirty=true'],
        cwd: repoRoot,
        env: wranglerEnv,
        shell: true,
      },
    ],
  };
}

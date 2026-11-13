// `npm run deploy:projection` / `deploy:material`: builds one site and uploads it to Cloudflare Pages (app/deploy R1-R6).
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runBuildPlan } from '../build/runBuildPlan.ts';
import { mergeStepEnv } from './mergeStepEnv.ts';
import { planDeploy, type DeployTarget } from './planDeploy.ts';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const requested = process.argv[2];
if (requested !== 'projection' && requested !== 'material') {
  console.error('Name the app: projection or material.');
  process.exit(2);
}
const target: DeployTarget = requested;

// R3: the Windows user-level variable first (a program started before the token was replaced still holds the old value), then the process environment.
function readVariable(name: string): string | undefined {
  const result = spawnSync('powershell', ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${name}','User')`], { encoding: 'utf8' });
  const userValue = result.status === 0 ? result.stdout.trim() : '';
  if (userValue !== '') return userValue;
  const inProcess = process.env[name];
  return inProcess === undefined || inProcess === '' ? undefined : inProcess;
}

const plan = planDeploy(target, repoRoot, {
  CLOUDFLARE_API_TOKEN_PT: readVariable('CLOUDFLARE_API_TOKEN_PT'),
  CLOUDFLARE_ACCOUNT_ID_PT: readVariable('CLOUDFLARE_ACCOUNT_ID_PT'),
});
if (!plan.ok) {
  console.error(plan.message);
  process.exit(2);
}

const outcome = runBuildPlan(plan.steps, {
  run(step) {
    console.log(`\n== ${step.name}`);
    const result = spawnSync(step.command, step.args, { cwd: step.cwd, stdio: 'inherit', shell: step.shell === true, env: mergeStepEnv(process.env, step.env) });
    return result.status ?? 1;
  },
  copy() {
    throw new Error('A deploy plan has no copy step.');
  },
});

if (!outcome.ok) {
  console.error(`\nDeploy stopped at "${outcome.failedStep}" (exit code ${outcome.code}).`);
  process.exit(outcome.code);
}
console.log(`\nDeployed ${target}.`);

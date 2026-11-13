// `npm run build:all [-- projection|material]`: builds the named app (default both) into builds/ (app/builds R1-R5).
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { planBuild, type BuildTarget } from './planBuild.ts';
import { runBuildPlan } from './runBuildPlan.ts';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const requested = process.argv[2] ?? 'all';
if (requested !== 'all' && requested !== 'projection' && requested !== 'material') {
  console.error(`Unknown target "${requested}". Use projection, material or nothing for both.`);
  process.exit(2);
}
const target: BuildTarget = requested;

const steps = planBuild(target, repoRoot);
const outcome = runBuildPlan(steps, {
  run(step) {
    console.log(`\n== ${step.name}`);
    const result = spawnSync(step.command, step.args, { cwd: step.cwd, stdio: 'inherit', env: { ...process.env, ...step.env } });
    return result.status ?? 1;
  },
  copy(step) {
    console.log(`\n== ${step.name}`);
    mkdirSync(path.dirname(step.to), { recursive: true });
    copyFileSync(step.from, step.to);
  },
});

if (!outcome.ok) {
  console.error(`\nBuild stopped at "${outcome.failedStep}" (exit code ${outcome.code}).`);
  process.exit(outcome.code);
}
for (const step of steps) if (step.kind === 'copy') console.log(`Built: ${step.to}`);

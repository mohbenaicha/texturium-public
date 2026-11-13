import type { BuildStep } from './planBuild.ts';

export interface StepExecutor {
  run(step: Extract<BuildStep, { kind: 'run' }>): number; // the exit code
  copy(step: Extract<BuildStep, { kind: 'copy' }>): void; // throws when the copy fails
}

export type BuildOutcome = { ok: true } | { ok: false; failedStep: string; code: number };

/** Builds R5: runs the steps in order and stops at the first failure, naming it. */
export function runBuildPlan(steps: BuildStep[], executor: StepExecutor): BuildOutcome {
  for (const step of steps) {
    if (step.kind === 'run') {
      const code = executor.run(step);
      if (code !== 0) return { ok: false, failedStep: step.name, code };
    } else {
      try {
        executor.copy(step);
      } catch {
        return { ok: false, failedStep: step.name, code: 1 };
      }
    }
  }
  return { ok: true };
}

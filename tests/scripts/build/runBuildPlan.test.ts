import { describe, expect, it } from 'vitest';
import type { BuildStep } from '../../../scripts/build/planBuild';
import { runBuildPlan, type StepExecutor } from '../../../scripts/build/runBuildPlan';

const run = (name: string): BuildStep => ({ kind: 'run', name, command: 'x', args: [], cwd: '/repo' });
const copy = (name: string): BuildStep => ({ kind: 'copy', name, from: 'a', to: 'b' });

function recordingExecutor(failing: string[] = []): { executor: StepExecutor; ran: string[] } {
  const ran: string[] = [];
  return {
    ran,
    executor: {
      run: (step) => {
        ran.push(step.name);
        return failing.includes(step.name) ? 3 : 0;
      },
      copy: (step) => {
        ran.push(step.name);
      },
    },
  };
}

describe('running the build plan (builds R5)', () => {
  it('R5 runs every step in order when all succeed', () => {
    const { executor, ran } = recordingExecutor();
    expect(runBuildPlan([run('one'), copy('two'), run('three')], executor)).toEqual({ ok: true });
    expect(ran).toEqual(['one', 'two', 'three']);
  });

  it('R5 stops at the first failing step, names it, returns its exit code and runs nothing later', () => {
    const { executor, ran } = recordingExecutor(['two']);
    expect(runBuildPlan([run('one'), run('two'), copy('three')], executor)).toEqual({ ok: false, failedStep: 'two', code: 3 });
    expect(ran).toEqual(['one', 'two']);
  });

  it('R5 a failed exe build never reaches the copy, so an earlier exe is not overwritten', () => {
    const { executor, ran } = recordingExecutor(['exe']);
    runBuildPlan([run('exe'), copy('copy')], executor);
    expect(ran).not.toContain('copy');
  });

  it('R5 a copy that throws stops the run and is reported with a non-zero code', () => {
    const executor: StepExecutor = { run: () => 0, copy: () => { throw new Error('locked'); } };
    expect(runBuildPlan([copy('copy'), run('after')], executor)).toEqual({ ok: false, failedStep: 'copy', code: 1 });
  });
});

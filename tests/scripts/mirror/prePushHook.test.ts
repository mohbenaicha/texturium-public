import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const PUSH_TO_MAIN = 'refs/heads/work abc123 refs/heads/main def456\n';
const PUSH_TO_OTHER = 'refs/heads/work abc123 refs/heads/work def456\n';

/** Runs the hook with the mirror check and the suite replaced by shell commands that print a marker. */
function runHook(pushLines: string, mirrorCheck: string, suite: string): { status: number | null; output: string } {
  const result = spawnSync('sh', ['.githooks/pre-push'], {
    cwd: repoRoot,
    input: pushLines,
    encoding: 'utf8',
    env: { ...process.env, PRE_PUSH_MIRROR_CHECK: mirrorCheck, PRE_PUSH_SUITE: suite },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('app/mirror R4a the push is blocked on the mirror checks', () => {
  it('R4a a failing mirror check on a push to main exits 1 and does not run the suite', () => {
    const { status, output } = runHook(PUSH_TO_MAIN, 'echo MIRROR-RAN; exit 3', 'echo SUITE-RAN');
    expect(status).toBe(1);
    expect(output).toContain('MIRROR-RAN');
    expect(output).not.toContain('SUITE-RAN');
  });

  it('R4a a passing mirror check on a push to main runs the suite and exits 0 even when the suite fails', () => {
    const { status, output } = runHook(PUSH_TO_MAIN, 'echo MIRROR-RAN', 'echo SUITE-RAN; exit 2');
    expect(status).toBe(0);
    expect(output).toContain('MIRROR-RAN');
    expect(output).toContain('SUITE-RAN');
  });

  it('R4a a push to another branch runs neither and exits 0', () => {
    const { status, output } = runHook(PUSH_TO_OTHER, 'echo MIRROR-RAN; exit 3', 'echo SUITE-RAN');
    expect(status).toBe(0);
    expect(output).not.toContain('MIRROR-RAN');
    expect(output).not.toContain('SUITE-RAN');
  });
});

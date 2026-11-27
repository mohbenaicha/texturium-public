// The contract of a run kind: when it claims a signal, and what a failed run repeats.
import { describe, expect, it, vi } from 'vitest';
import { defineRunKind, hasListedMaterials, hasShownModel, hasShownModelAndMaterials, type MaterialsRunEnvironment, type RunEnvironment } from '../../../src/app/generate/runKind';

type Retry = { logId: string };

function setup(options: { offersKeepWithout?: boolean } = {}) {
  const outcomes: (Retry | null)[] = [];
  const run = vi.fn<(env: MaterialsRunEnvironment, signal: AbortSignal, resume: Retry | null, keepWithout: boolean) => Promise<Retry | null>>(async () => outcomes.shift() ?? null);
  const kind = defineRunKind({ isReady: hasListedMaterials, run, previewAtlas: vi.fn(), ...options });
  const signal = new AbortController().signal;
  const env = (materials: unknown = []) => ({ materials, claimSignal: vi.fn(() => signal) }) as unknown as RunEnvironment;
  return { kind, run, outcomes, env, signal };
}

describe('defineRunKind (generate R19)', () => {
  it('generate R19 a start that is not ready claims no signal and runs nothing', () => {
    const { kind, run, env } = setup();
    const notReady = env(null);
    expect(kind.start(notReady)).toBeNull();
    expect(notReady.claimSignal).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('generate R19 a start claims the signal before the run is called, with no checkpoint', async () => {
    const { kind, run, env, signal } = setup();
    const ready = env();
    const outcome = kind.start(ready);
    expect(ready.claimSignal).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(ready, signal, null, false);
    await expect(outcome).resolves.toBeNull();
  });

  it('generate R19 a failed run is repeated with what it kept, and stays when the repeat is not ready', async () => {
    const { kind, run, outcomes, env, signal } = setup();
    const kept = { logId: 'row' };
    outcomes.push(kept);
    const failed = (await kind.start(env()))!;
    expect(failed.keepWithout).toBeUndefined();
    expect(failed.retry(env(null))).toBeNull();
    const later = env();
    await failed.retry(later);
    expect(run).toHaveBeenLastCalledWith(later, signal, kept, false);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('custom R29 a kind that offers Keep without repeats with keepWithout, and its own failure can be kept again', async () => {
    const { kind, run, outcomes, env, signal } = setup({ offersKeepWithout: true });
    const first = { logId: 'first' };
    const second = { logId: 'second' };
    outcomes.push(first, second);
    const failed = (await kind.start(env()))!;
    const later = env();
    const again = (await failed.keepWithout!(later))!;
    expect(run).toHaveBeenLastCalledWith(later, signal, first, true);
    await again.retry(later);
    expect(run).toHaveBeenLastCalledWith(later, signal, second, false);
  });
});

describe('what a run kind needs (generate R19, normal-map R7)', () => {
  const env = (viewport: unknown, engineModel: unknown, materials: unknown) => ({ viewport, engineModel, materials }) as unknown as RunEnvironment;

  it.each([
    ['all three', env({}, {}, []), [true, true, true]],
    ['no viewport', env(null, {}, []), [false, true, false]],
    ['no engine model', env({}, null, []), [false, true, false]],
    ['no material list', env({}, {}, null), [true, false, false]],
  ])('generate R19 normal-map R7 with %s', (_name, given, expected) => {
    expect([hasShownModel(given), hasListedMaterials(given), hasShownModelAndMaterials(given)]).toEqual(expected);
  });
});

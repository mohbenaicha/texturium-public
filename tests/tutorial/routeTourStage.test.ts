import { describe, expect, it, vi } from 'vitest';
import { createRouteTourStage, type RouteTourStageDeps } from '../../src/tutorial/routeTourStage';
import type { TourStep } from '../../src/tutorial/tourTypes';

const step = (id: string, extra: Partial<TourStep> = {}): TourStep => ({ id, anchor: id, ...extra });
const signal = (): AbortSignal => new AbortController().signal;

const setup = (overrides: Partial<RouteTourStageDeps> = {}) => {
  let hash = '#/p/demo';
  const log: string[] = [];
  const stage = createRouteTourStage({
    hashFor: async (name) => (name === 'list' ? '#/' : '#/p/demo'),
    listHash: () => '#/',
    currentHash: () => hash,
    goTo: (next) => {
      hash = next;
      log.push(`go ${next}`);
    },
    openReveal: (id) => {
      log.push(`open ${id}`);
      return true;
    },
    closeReveal: (id) => void log.push(`close ${id}`),
    pollMs: 1,
    revealTimeoutMs: 30,
    ...overrides,
  });
  return { stage, log };
};

describe('app/tutorial route stage (R6, R7)', () => {
  it('TestR6_a_step_waits_for_an_owner_that_appears_late_and_for_it_to_be_ready', async () => {
    let tries = 0;
    let checks = 0;
    const { stage } = setup({ openReveal: () => ++tries > 2, isRevealReady: () => ++checks > 3, revealTimeoutMs: 5000 }); // Windows timers are coarse
    await stage.enter(step('a', { reveal: ['set'] }), signal());
    expect(tries).toBe(3);
    expect(checks).toBe(4);
  });

  it('TestR6_reveals_of_one_step_share_one_time_budget', async () => {
    const opened: string[] = [];
    const { stage } = setup({
      openReveal: (id) => {
        opened.push(id);
        return true;
      },
      isRevealReady: () => false,
    });
    const started = Date.now();
    await stage.enter(step('a', { reveal: ['one', 'two', 'three'] }), signal());
    expect(Date.now() - started).toBeLessThan(1000);
    expect(opened).toEqual(['one', 'two', 'three']); // each is still opened once the budget is spent, with no further wait
  });

  it('TestR6_a_newer_move_stops_the_wait', async () => {
    const move = new AbortController();
    const ready = vi.fn(() => false);
    const { stage } = setup({ isRevealReady: ready, revealTimeoutMs: 60_000 });
    setTimeout(() => move.abort(), 10);
    await stage.enter(step('a', { reveal: ['set'] }), move.signal);
    expect(ready).toHaveBeenCalled();
  });

  it('TestR7_a_close_is_finished_before_the_tour_goes_to_another_view', async () => {
    const log: string[] = [];
    const { stage } = setup({
      goTo: (next) => void log.push(`go ${next}`),
      closeReveal: async (id) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push(`closed ${id}`);
      },
    });
    await stage.enter(step('a', { reveal: ['set'] }), signal());
    await stage.enter(step('b', { stage: 'list' }), signal());
    expect(log).toEqual(['closed set', 'go #/']);
  });

  it('TestR7_leaving_waits_for_closes_before_returning', async () => {
    const log: string[] = [];
    let hash = '#/';
    const { stage } = setup({
      currentHash: () => hash,
      goTo: (next) => {
        hash = next;
        log.push(`go ${next}`);
      },
      closeReveal: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push('closed');
      },
    });
    await stage.enter(step('a', { reveal: ['set'] }), signal());
    await stage.leave();
    expect(log).toEqual(['go #/p/demo', 'closed', 'go #/']);
  });
});

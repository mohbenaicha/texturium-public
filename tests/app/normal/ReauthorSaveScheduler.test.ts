import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_DELAY_MS, createSaveScheduler } from '../../../src/app/normal/ReauthorSaveScheduler';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('ReauthorSaveScheduler', () => {
  it('normal-reauthor R13 the delay is 2 seconds: nothing at 1999 ms, one call at 2000 ms', () => {
    const fired = vi.fn();
    createSaveScheduler(fired).arm();
    expect(SAVE_DELAY_MS).toBe(2000);
    vi.advanceTimersByTime(1999);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R13 arming again restarts the wait: finished jobs within 2 s give one call, 2 s after the last', () => {
    const fired = vi.fn();
    const scheduler = createSaveScheduler(fired);
    scheduler.arm();
    vi.advanceTimersByTime(1500);
    scheduler.arm();
    vi.advanceTimersByTime(1999);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R14 cancel stops a pending call and leaves no timer; cancel with nothing pending is harmless', () => {
    const fired = vi.fn();
    const scheduler = createSaveScheduler(fired);
    scheduler.cancel();
    scheduler.arm();
    scheduler.cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('normal-reauthor R13 it can be armed again after it fired', () => {
    const fired = vi.fn();
    const scheduler = createSaveScheduler(fired);
    scheduler.arm();
    vi.advanceTimersByTime(2000);
    scheduler.arm();
    vi.advanceTimersByTime(2000);
    expect(fired).toHaveBeenCalledTimes(2);
  });
});

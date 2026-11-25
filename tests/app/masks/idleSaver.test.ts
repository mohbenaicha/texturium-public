import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdleSaver } from '../../../src/app/masks/idleSaver';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createIdleSaver flushAll (mask-bake-session R11)', () => {
  it('mask-bake-session R11 flushAll saves with nothing pending and says it is a flush point; an idle save is told it is not', async () => {
    vi.useFakeTimers();
    const modes: boolean[] = [];
    const saver = createIdleSaver(async (atFlush) => (modes.push(atFlush), true), 100);
    expect(await saver.flushAll()).toBe(true);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(modes).toEqual([true, false]);
    vi.useRealTimers();
  });

  it('mask-bake-session R11 a flush point and an idle save never overlap: an edit during the flush is saved after it, not beside it', async () => {
    vi.useFakeTimers();
    let active = 0;
    let overlapped = false;
    const finish: Array<() => void> = [];
    const saver = createIdleSaver(() => new Promise<boolean>((resolve) => {
      active += 1;
      overlapped = overlapped || active > 1;
      finish.push(() => { active -= 1; resolve(true); });
    }), 50);
    const flushed = saver.flushAll();
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(finish).toHaveLength(1); // the idle timer started nothing beside the flush
    finish.shift()!();
    await vi.advanceTimersByTimeAsync(0);
    finish.shift()?.();
    await flushed;
    expect(overlapped).toBe(false);
    vi.useRealTimers();
  });
});

describe('createIdleSaver (mask-mode R14)', () => {
  it('mask-mode R14 saves once, 2 seconds after the last edit, however many edits came', async () => {
    const save = vi.fn(async () => true);
    const saver = createIdleSaver(save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(1500);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(1500);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R14 a flush saves at once when something is pending, and the idle timer then does not save again', async () => {
    const save = vi.fn(async () => true);
    const saver = createIdleSaver(save);
    saver.schedule();
    expect(await saver.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R14 a flush with nothing pending saves nothing and answers true', async () => {
    const save = vi.fn(async () => true);
    expect(await createIdleSaver(save).flush()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('mask-mode R14 an edit that arrives while a save runs is saved by a second save after it, never at the same time', async () => {
    let running = 0;
    let overlapped = false;
    const finish: (() => void)[] = [];
    const save = vi.fn(() => new Promise<boolean>((resolve) => {
      running += 1;
      overlapped ||= running > 1;
      finish.push(() => { running -= 1; resolve(true); });
    }));
    const saver = createIdleSaver(save);
    saver.schedule();
    const first = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    saver.schedule();
    const second = saver.flush();
    finish[0]!();
    await vi.advanceTimersByTimeAsync(0);
    finish[1]!();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
    expect(overlapped).toBe(false);
  });

  it('mask-mode R14 a failed save keeps the edit pending: the next idle pause or flush tries again', async () => {
    const save = vi.fn(async () => false);
    const saver = createIdleSaver(save);
    saver.schedule();
    expect(await saver.flush()).toBe(false);
    save.mockImplementation(async () => true);
    expect(await saver.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('mask-mode R14 after dispose nothing is saved, not even by the timer', async () => {
    const save = vi.fn(async () => true);
    const saver = createIdleSaver(save);
    saver.schedule();
    saver.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    expect(await saver.flush()).toBe(true);
  });
});

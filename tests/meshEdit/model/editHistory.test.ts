import { describe, expect, it } from 'vitest';
import { createEditHistory, type HistoryEntry } from '../../../src/meshEdit/model/editHistory';

function entry(log: string[], name: string, bytes = 10): HistoryEntry {
  return { bytes, undo: () => log.push(`undo ${name}`), redo: () => log.push(`redo ${name}`) };
}

describe('R23 edit history', () => {
  it('R23 undoes the newest edit first and redoes in the order they were undone', () => {
    const log: string[] = [];
    const history = createEditHistory();
    history.push(entry(log, 'a'));
    history.push(entry(log, 'b'));
    expect(history.undo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(false);
    expect(log).toEqual(['undo b', 'undo a', 'redo a', 'redo b']);
  });

  it('R23 reports whether there is something to undo or redo', () => {
    const history = createEditHistory();
    expect([history.canUndo(), history.canRedo()]).toEqual([false, false]);
    history.push(entry([], 'a'));
    expect([history.canUndo(), history.canRedo()]).toEqual([true, false]);
    history.undo();
    expect([history.canUndo(), history.canRedo()]).toEqual([false, true]);
  });

  it('R23 a new edit clears the redo steps', () => {
    const history = createEditHistory();
    history.push(entry([], 'a'));
    history.undo();
    history.push(entry([], 'b'));
    expect(history.canRedo()).toBe(false);
  });

  it('R23 keeps the last 30 steps and drops the oldest', () => {
    const log: string[] = [];
    const history = createEditHistory();
    for (let i = 0; i < 35; i += 1) history.push(entry(log, String(i)));
    let undone = 0;
    while (history.undo()) undone += 1;
    expect(undone).toBe(30);
    expect(log[0]).toBe('undo 34');
    expect(log.at(-1)).toBe('undo 5');
  });

  it('R23 keeps the entries within the byte cap, dropping the oldest first, but always the newest', () => {
    const history = createEditHistory({ maxSteps: 30, maxBytes: 100 });
    history.push(entry([], 'a', 60));
    history.push(entry([], 'b', 60));
    expect(history.bytes()).toBe(60);
    history.push(entry([], 'huge', 500));
    expect(history.bytes()).toBe(500);
    expect(history.canUndo()).toBe(true);
  });

  it('R23 clear forgets everything', () => {
    const history = createEditHistory();
    history.push(entry([], 'a'));
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.bytes()).toBe(0);
  });
});

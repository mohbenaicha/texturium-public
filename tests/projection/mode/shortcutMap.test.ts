import { describe, expect, it } from 'vitest';
import { findShortcut, shortcutEntries, shortcutsForScope } from '../../../src/projection/mode/shortcutMap';

const keysOf = (id: string): string | undefined => shortcutEntries.find((entry) => entry.id === id)?.keys;

describe('shortcutMap', () => {
  it('R9 every entry has an id, keys, a label and a known scope, and ids are unique', () => {
    const ids = shortcutEntries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of shortcutEntries) {
      expect(entry.id, entry.label).not.toBe('');
      expect(entry.keys, entry.id).not.toBe('');
      expect(entry.label, entry.id).not.toBe('');
      expect(['projection', 'brush', 'layer', 'viewport']).toContain(entry.scope);
    }
  });

  it('R5 Tab toggles the mode in projection mode', () => {
    expect(findShortcut('toggle-mode')).toMatchObject({ keys: 'Tab', scope: 'projection' });
  });

  it('R9 Brush mode has A, S, E and R for Add, Remove, Equalize and Restore', () => {
    const brush = shortcutsForScope('brush').filter((entry) => entry.id.startsWith('op-'));
    expect(brush.map((entry) => [entry.keys, entry.label])).toEqual([
      ['A', 'Add'],
      ['S', 'Remove'],
      ['E', 'Equalize'],
      ['R', 'Restore'],
    ]);
  });

  it('R9 Layer mode has A for Add/Remove and E for Equalize, and no S or R', () => {
    const layer = shortcutsForScope('layer').filter((entry) => entry.id.startsWith('op-'));
    expect(layer.map((entry) => [entry.keys, entry.label])).toEqual([
      ['A', 'Add/Remove'],
      ['E', 'Equalize'],
    ]);
  });

  it('R17 keys 1-6 switch a layer and flash it with one press, and the label no longer speaks of pressing twice', () => {
    const entry = findShortcut('layer-flash');
    expect(entry?.keys).toBe('1-6');
    expect(entry?.label).not.toMatch(/twice/i);
    expect(entry?.label).toMatch(/switch/i);
    expect(entry?.label).toMatch(/flash/i);
  });

  it('R15 undo and redo list their Ctrl and Cmd forms', () => {
    expect(keysOf('undo')).toBe('Ctrl+Z / Cmd+Z');
    expect(keysOf('redo')).toBe('Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y');
  });

  it('R23, R11 the movement shortcuts (no button): Shift+move and Alt+move in Brush mode, Ctrl+move in Layer mode', () => {
    expect(findShortcut('brush-size-drag')).toMatchObject({ keys: 'Shift+move left/right', scope: 'brush' });
    expect(findShortcut('brush-strength-softness-drag')).toMatchObject({ keys: 'Alt+move', scope: 'brush' });
    expect(findShortcut('layer-drag')).toMatchObject({ keys: 'Ctrl+move', scope: 'layer' });
  });

  it('R20 the viewport entries list the camera gestures: orbit, pan and zoom', () => {
    expect(shortcutsForScope('viewport').map((entry) => entry.keys)).toEqual(['Right drag', 'Middle drag', 'Scroll']);
  });

  it('R13 there is no entry for a Select tool, a global slider or a pair slider', () => {
    for (const entry of shortcutEntries) expect(`${entry.id} ${entry.label}`).not.toMatch(/select|global|pair/i);
  });

  it('R9 findShortcut gives null for an unknown id, and shortcutsForScope keeps the table order', () => {
    expect(findShortcut('nope')).toBeNull();
    const projection = shortcutsForScope('projection').map((entry) => entry.id);
    expect(projection).toEqual(shortcutEntries.filter((entry) => entry.scope === 'projection').map((entry) => entry.id));
  });
});

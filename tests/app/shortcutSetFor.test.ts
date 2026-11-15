import { describe, expect, it } from 'vitest';
import { MESH_EDIT_SHORTCUTS } from '../../src/meshEdit/ui/meshEditShortcuts';
import { PROJECTION_SHORTCUTS } from '../../src/projection/mode/ui/projectionShortcuts';
import { shortcutSetFor } from '../../src/app/shortcutSetFor';
import { ORBIT_SHORTCUTS } from '../../src/viewport/shortcutSet';

const pairs = (set: { entries: readonly { keys: string; action: string }[] }): string[] => set.entries.map((entry) => `${entry.keys} | ${entry.action}`);

describe('app/shortcuts which set the project view shows (R5 R6)', () => {
  it('R6 mesh edit wins, then an open projection set, otherwise the orbit set', () => {
    expect(shortcutSetFor({ meshEditRunning: true, projectionOpen: true })).toBe(MESH_EDIT_SHORTCUTS);
    expect(shortcutSetFor({ meshEditRunning: false, projectionOpen: true })).toBe(PROJECTION_SHORTCUTS);
    expect(shortcutSetFor({ meshEditRunning: false, projectionOpen: false })).toBe(ORBIT_SHORTCUTS);
  });

  it('R5 the projection set names the keys of handleModeKeys and the hover gestures', () => {
    expect(pairs(PROJECTION_SHORTCUTS)).toEqual([
      'Tab | Switch Brush and Layer',
      'A / S / E / R | Add, Remove, Equalise, Restore',
      '1 - 6 | Switch a layer (twice: flash its coverage)',
      'Shift + move | Brush size',
      'Alt + move | Strength and softness',
      'Ctrl + move | Layer weight (Layer mode)',
      'Ctrl + Z / Ctrl + Y | Undo / Redo',
      'Right-drag | Orbit',
      'Middle-drag | Pan',
      'Scroll | Zoom',
    ]);
  });

  it('R5 the mesh edit set names the keys of the mesh edit input', () => {
    expect(pairs(MESH_EDIT_SHORTCUTS)).toEqual([
      'Drag | Box or lasso select (B / L)',
      'Shift + drag | Add to the selection',
      'Alt + drag | Remove from the selection',
      'Ctrl + click | Hide or show one part',
      'G / S / R | Move, Scale, Rotate',
      'X / Y / Z | Lock an axis',
      'H | Hide the selection',
      'Alt + H | Show all',
      'Enter | Apply the transform',
      'Esc | Cancel, or leave',
      'Ctrl + Z / Ctrl + Y | Undo / Redo',
      'Right-drag | Orbit',
      'Scroll | Zoom',
    ]);
  });
});

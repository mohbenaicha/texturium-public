import { describe, expect, it } from 'vitest';
import { describeUvNotice } from '../../src/app/describeUvNotice';

describe('describeUvNotice (mesh edit R32, mask-mode R26)', () => {
  it('mask-mode R26 nothing to warn about gives no note', () => {
    expect(describeUvNotice({ hasHiddenParts: false, hasMasksRecord: false })).toBeNull();
  });

  it('mesh edit R32 hidden parts alone keep their own note', () => {
    expect(describeUvNotice({ hasHiddenParts: true, hasMasksRecord: false })).toBe('Hidden parts will be shown.');
  });

  it('mask-mode R26 a masks record is named: the unwrap removes it', () => {
    expect(describeUvNotice({ hasHiddenParts: false, hasMasksRecord: true })).toBe('This also removes the current material masks.');
  });

  it('mask-mode R26 both notes come together, hidden parts first', () => {
    expect(describeUvNotice({ hasHiddenParts: true, hasMasksRecord: true })).toBe('Hidden parts will be shown. This also removes the current material masks.');
  });
});

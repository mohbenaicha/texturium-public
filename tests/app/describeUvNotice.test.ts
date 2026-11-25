import { describe, expect, it } from 'vitest';
import { describeUvNotice } from '../../src/app/describeUvNotice';

const none = { hasHiddenParts: false, hasMasksRecord: false, hasNormalRecipes: false, hasHeightRecipes: false };

describe('describeUvNotice (mesh edit R32, mask-mode R26, normal-reauthor R18)', () => {
  it('mask-mode R26 nothing to warn about gives no note', () => {
    expect(describeUvNotice(none)).toBeNull();
  });

  it('mesh edit R32 hidden parts alone keep their own note', () => {
    expect(describeUvNotice({ ...none, hasHiddenParts: true })).toBe('Hidden parts will be shown.');
  });

  it('mask-mode R26 a masks record is named: the unwrap removes it', () => {
    expect(describeUvNotice({ ...none, hasMasksRecord: true })).toBe('This also removes the current material masks.');
  });

  it('mask-mode R26 both notes come together, hidden parts first', () => {
    expect(describeUvNotice({ ...none, hasHiddenParts: true, hasMasksRecord: true })).toBe('Hidden parts will be shown. This also removes the current material masks.');
  });

  it('normal-reauthor R18 a normal map with editing settings is named: the unwrap removes them and the maps are generated again', () => {
    expect(describeUvNotice({ ...none, hasNormalRecipes: true })).toBe('This also removes the editing settings of the normal maps. Generate the normal maps again for the new layout.');
  });

  it('normal-height-edit R13 a normal map whose height is kept also says it will no longer be sharpenable, after the normal maps note', () => {
    expect(describeUvNotice({ ...none, hasNormalRecipes: true, hasHeightRecipes: true })).toBe(
      'This also removes the editing settings of the normal maps. Generate the normal maps again for the new layout. Normal maps that can be sharpened will no longer be sharpenable.',
    );
  });

  it('normal-reauthor R18 all three notes come together in the order hidden parts, masks, normal maps', () => {
    expect(describeUvNotice({ ...none, hasHiddenParts: true, hasMasksRecord: true, hasNormalRecipes: true })).toBe(
      'Hidden parts will be shown. This also removes the current material masks. This also removes the editing settings of the normal maps. Generate the normal maps again for the new layout.',
    );
  });
});

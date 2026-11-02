import { describe, expect, it } from 'vitest';
import { isPlainSetId, setImageBlobKey } from '../../../src/projects/records/blobKeys';

describe('blob key names', () => {
  it('custom R25 a set\'s images live in the set folder, one file per image index', () => {
    expect(setImageBlobKey('set-9', 0)).toBe('sets/set-9/images/0');
    expect(setImageBlobKey('set-9', 3)).toBe('sets/set-9/images/3');
  });

  it('R3 a set id is a plain name: separators, dot segments, spaces and empty ids are refused', () => {
    for (const id of ['set-1', 'a.b_c-D', '3f2a9c1e-77aa-4b0c-9a55-0123456789ab']) expect(isPlainSetId(id), id).toBe(true);
    for (const id of ['', '.', '..', 's/child', 'a\\b', 'a b', '../x', 'nul\0byte']) expect(isPlainSetId(id), JSON.stringify(id)).toBe(false);
  });
});

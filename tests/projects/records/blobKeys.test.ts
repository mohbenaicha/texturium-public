import { describe, expect, it } from 'vitest';
import { isPlainSetId, returnedImageBlobKey } from '../../../src/projects/records/blobKeys';

describe('blob key names', () => {
  it('R3 returned images live in the set folder', () => {
    expect(returnedImageBlobKey('set-9')).toBe('sets/set-9/returned.png');
  });

  it('R3 a set id is a plain name: separators, dot segments, spaces and empty ids are refused', () => {
    for (const id of ['set-1', 'a.b_c-D', '3f2a9c1e-77aa-4b0c-9a55-0123456789ab']) expect(isPlainSetId(id), id).toBe(true);
    for (const id of ['', '.', '..', 's/child', 'a\\b', 'a b', '../x', 'nul\0byte']) expect(isPlainSetId(id), JSON.stringify(id)).toBe(false);
  });
});

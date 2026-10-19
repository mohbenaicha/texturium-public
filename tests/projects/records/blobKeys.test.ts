import { describe, expect, it } from 'vitest';
import { bakeBlobKey, isPlainSetId, returnedImageBlobKey, textureBlobKey } from '../../../src/projects/records/blobKeys';
import { isSafeBlobKey } from '../../../src/projects/records/projectRecords';

describe('blob key names', () => {
  it('R3 a texture file is named from its material and channel under textures/', () => {
    expect(textureBlobKey('Body', 'albedo', [])).toBe('textures/Body-albedo.png');
  });

  it('R3 characters that could break a path become underscores, and the result is always a safe key', () => {
    for (const material of ['a/b', '..', '../../x', 'back\\slash', 'C:evil', '', '  ', 'nul\0byte', 'ünï côde ✓']) {
      const key = textureBlobKey(material, 'normal', []);
      expect(isSafeBlobKey(key), `${JSON.stringify(material)} -> ${key}`).toBe(true);
      expect(key.startsWith('textures/')).toBe(true);
      expect(key.slice('textures/'.length).includes('/')).toBe(false);
    }
    expect(textureBlobKey('a/b', 'rough', [])).toBe('textures/a_b-rough.png');
  });

  it('R3 two textures that would get the same name get -2, -3 so none overwrites another', () => {
    const first = textureBlobKey('a/b', 'albedo', []);
    const second = textureBlobKey('a_b', 'albedo', [first]);
    const third = textureBlobKey('a?b', 'albedo', [first, second]);
    expect(new Set([first, second, third]).size).toBe(3);
    expect(second).toBe('textures/a_b-albedo-2.png');
    expect(third).toBe('textures/a_b-albedo-3.png');
  });

  it('R3 returned images and bakes live in the set folder', () => {
    expect(returnedImageBlobKey('set-9')).toBe('sets/set-9/returned.png');
    expect(bakeBlobKey('set-9', 'b7')).toBe('sets/set-9/bake-b7.png');
  });

  it('R3 a set id is a plain name: separators, dot segments, spaces and empty ids are refused', () => {
    for (const id of ['set-1', 'a.b_c-D', '3f2a9c1e-77aa-4b0c-9a55-0123456789ab']) expect(isPlainSetId(id), id).toBe(true);
    for (const id of ['', '.', '..', 's/child', 'a\\b', 'a b', '../x', 'nul\0byte']) expect(isPlainSetId(id), JSON.stringify(id)).toBe(false);
  });
});

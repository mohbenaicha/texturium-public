import { MeshStandardMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createShownPictures } from '../../src/viewport/shownPictures';

const fakeBitmap = (): ImageBitmap & { close: ReturnType<typeof vi.fn> } => ({ width: 2, height: 2, close: vi.fn() }) as never;

describe('shown pictures', () => {
  it('textures R13 with no model a given picture is closed, and a replaced bitmap or patched texels stay with the caller', () => {
    const pictures = createShownPictures(vi.fn());
    const given = fakeBitmap();
    pictures.set(0, 'albedo', { id: 'a', bitmap: given });
    expect(given.close).toHaveBeenCalledTimes(1);
    const offered = fakeBitmap();
    expect(pictures.replaceBitmap('a', offered)).toBe(false);
    expect(pictures.patchRects('a', 2, [], {} as never)).toBe(false);
    expect(offered.close).not.toHaveBeenCalled();
  });

  it('textures R13 detach releases the pictures of the model, and the next model starts with none', () => {
    const onChanged = vi.fn();
    const pictures = createShownPictures(onChanged);
    const first = new MeshStandardMaterial();
    pictures.attach([first]);
    const bitmap = fakeBitmap();
    pictures.set(0, 'albedo', { id: 'a', bitmap });
    expect(first.map?.image).toBe(bitmap);
    expect(onChanged).toHaveBeenCalledTimes(1);

    pictures.detach();
    pictures.detach();

    expect(first.map).toBeNull();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    const second = new MeshStandardMaterial();
    pictures.attach([second]);
    expect(second.map).toBeNull();
    expect(pictures.replaceBitmap('a', fakeBitmap())).toBe(false);
  });
});

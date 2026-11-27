import type { Material } from 'three';
import { createMaterialPictures, type MaterialPictures } from './materialPictures';

interface ShownPictures extends Pick<MaterialPictures, 'set' | 'replaceBitmap' | 'patchRects'> {
  attach(materials: readonly Material[]): void; // the source materials of a model that was loaded
  detach(): void; // releases every picture of that model; none is carried over to the next
}

// The pictures laid over whichever model is shown. With none, a picture given to `set` is closed (the viewport owns its bitmap),
// while a replaced bitmap or patched rectangles stay with the caller.
export function createShownPictures(onChanged: () => void): ShownPictures {
  let pictures: MaterialPictures | undefined;

  return {
    attach(materials) {
      pictures = createMaterialPictures(materials, onChanged);
    },
    detach() {
      const released = pictures;
      pictures = undefined;
      released?.release();
    },
    set(materialIndex, channel, picture) {
      if (pictures) pictures.set(materialIndex, channel, picture);
      else picture?.bitmap.close(); // no model to show it on
    },
    replaceBitmap: (pictureId, bitmap) => pictures?.replaceBitmap(pictureId, bitmap) ?? false,
    patchRects: (pictureId, size, rects, renderer) => pictures?.patchRects(pictureId, size, rects, renderer) ?? false,
  };
}

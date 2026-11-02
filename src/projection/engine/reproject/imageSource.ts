import { engineFailure, type Result } from '../errors';

export interface ImageSize {
  width: number;
  height: number;
}

// Custom R21, R24: the returned images of a set, as the caller gives them to createSession. `open` returns a bitmap the engine
// owns and closes once the tiles of that image are uploaded; the caller never caches it. It stays valid for the session's life
// (a rebuild opens the images again). `sizes` are the stored sizes of the files, so the layer size is known before any is decoded.
export interface SetImages {
  sizes: readonly ImageSize[];
  open(index: number): Promise<Result<ImageBitmap>>;
}

export interface OpenedImage {
  bitmap: ImageBitmap;
  release(): void;
}

// What the entry-time steps read: one image at a time, opened and released by whoever uses it.
export interface ImageSource {
  sizes: readonly ImageSize[];
  open(index: number): Promise<Result<OpenedImage>>;
}

const unreadable = (index: number, cause?: unknown) => engineFailure('image-unreadable', `The set's image ${index + 1} could not be read.`, cause);

export function sourceFromSetImages(images: SetImages): ImageSource {
  return {
    sizes: images.sizes,
    async open(index) {
      if (index < 0 || index >= images.sizes.length) return unreadable(index);
      try {
        const opened = await images.open(index);
        if (!opened.ok) return unreadable(index, opened.error.message);
        const bitmap = opened.value;
        return { ok: true, value: { bitmap, release: () => bitmap.close() } };
      } catch (error) {
        return unreadable(index, error);
      }
    },
  };
}

// Keeps the image last asked for open while it is asked for again, and releases it when another one is asked for or on release():
// a caller that visits its cameras grouped by image has one bitmap open at a time and opens each image once.
export function createImageCursor(source: ImageSource): { open(index: number): Promise<Result<ImageBitmap>>; release(): void } {
  let current: { index: number; image: OpenedImage } | undefined;
  const release = (): void => {
    current?.image.release();
    current = undefined;
  };
  return {
    async open(index) {
      if (current?.index === index) return { ok: true, value: current.image.bitmap };
      release();
      const opened = await source.open(index);
      if (!opened.ok) return opened;
      current = { index, image: opened.value };
      return { ok: true, value: opened.value.bitmap };
    },
    release,
  };
}

// The one image of a standard set, already decoded: its owner keeps it open, so releasing does nothing.
export function sourceFromBitmap(bitmap: ImageBitmap): ImageSource {
  return {
    sizes: [{ width: bitmap.width, height: bitmap.height }],
    open: async (index) => (index === 0 ? { ok: true, value: { bitmap, release: () => undefined } } : unreadable(index)),
  };
}

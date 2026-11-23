import type { ModelMaterialRecord, ModelTextureRecord } from '../../viewport';
import type { DecodedImage, ImageChannel, ImageMaterial, ImageReaders } from './imagesInForce';

const OWN_CHANNELS: readonly ImageChannel[] = ['albedo', 'normal', 'rough', 'metal'];
const PACKED_BYTE: Partial<Record<ImageChannel, number>> = { rough: 1, metal: 2 }; // glTF packs roughness in green and metalness in blue

/** textures R24: for each material the key of the image the model file itself carries per channel (occlusion is not a channel the app overrides). */
export function ownImagesOf(textures: readonly ModelTextureRecord[], materials: readonly ModelMaterialRecord[]): ImageMaterial[] {
  return materials.map((material) => {
    const ownImages: ImageMaterial['ownImages'] = {};
    for (const texture of textures) {
      if (texture.materialIndex === material.index && (OWN_CHANNELS as readonly string[]).includes(texture.channel)) ownImages[texture.channel as ImageChannel] = `${material.index}:${texture.channel}`;
    }
    return { materialIndex: material.index, materialName: material.name, ownImages };
  });
}

/** textures R25: the model's own albedo of one material as a PNG file with its size; null when the material has none. */
export function readModelAlbedoOf(textures: readonly ModelTextureRecord[]): (materialIndex: number) => Promise<{ blob: Blob; width: number; height: number } | null> {
  return async (materialIndex) => {
    const texture = textures.find((candidate) => candidate.materialIndex === materialIndex && candidate.channel === 'albedo');
    return texture === undefined ? null : { blob: await texture.bytes(), width: texture.width, height: texture.height };
  };
}

/** textures R25: one byte of every pixel (0 red, 1 green, 2 blue) as an opaque grey picture. */
export function extractChannelAsGrey(image: DecodedImage, byte: number): DecodedImage {
  const data = new Uint8ClampedArray(image.data.length);
  for (let at = 0; at < data.length; at += 4) data.fill(image.data[at + byte]!, at, at + 3);
  for (let at = 3; at < data.length; at += 4) data[at] = 255;
  return { width: image.width, height: image.height, data };
}

/** The browser's decode of a picture file to RGBA bytes at its own size. */
export async function decodePictureBlob(blob: Blob): Promise<DecodedImage> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, data };
  } finally {
    bitmap.close();
  }
}

interface ReaderOptions {
  readPictureBlob: (pictureId: string) => Promise<Blob | null>; // the project's stored picture file; null when it is gone
  textures: readonly ModelTextureRecord[]; // the model's own pictures
  decode?: (blob: Blob) => Promise<DecodedImage>;
}

/** textures R25: reads the images in force: an override picture from the project, or the model's own image (a packed rough or metal one through its channel). A missing image throws. */
export function createImageReaders({ readPictureBlob, textures, decode = decodePictureBlob }: ReaderOptions): ImageReaders {
  return {
    async readPicture(pictureId) {
      const blob = await readPictureBlob(pictureId);
      if (blob === null) throw new Error(`The picture ${pictureId} is missing.`);
      return decode(blob);
    },
    async readModelImage(materialIndex, channel) {
      const texture = textures.find((candidate) => candidate.materialIndex === materialIndex && candidate.channel === channel);
      if (texture === undefined) throw new Error(`Material ${materialIndex} has no own ${channel} image.`);
      const image = await decode(await texture.bytes());
      const byte = PACKED_BYTE[channel];
      return byte === undefined ? image : extractChannelAsGrey(image, byte);
    },
  };
}

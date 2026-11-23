import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';

export type ImageChannel = SlotRecord['channel'];

interface ProjectPictures {
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
}

/** A material of the shown model: its index and name, and the key of the image the model file itself carries per channel (absent: none). */
export interface ImageMaterial {
  materialIndex: number;
  materialName: string;
  ownImages: Partial<Record<ImageChannel, string>>;
}

export type ImageInForce = { kind: 'picture'; id: string } | { kind: 'model'; key: string } | { kind: 'mixed' } | { kind: 'none' };

export interface DecodedImage {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

const sameImage = (a: ImageInForce, b: ImageInForce): boolean => a.kind === b.kind && (a.kind === 'picture' ? a.id === (b as typeof a).id : a.kind === 'model' ? a.key === (b as typeof a).key : true);

function imageOfMaterial(project: ProjectPictures, material: ImageMaterial, channel: ImageChannel): ImageInForce {
  const slot = project.slots.find((candidate) => candidate.channel === channel && candidate.materialIndex === material.materialIndex && candidate.materialName === material.materialName);
  if (slot !== undefined && project.pictures.some((picture) => picture.id === slot.pictureId)) return { kind: 'picture', id: slot.pictureId };
  const own = material.ownImages[channel];
  return own === undefined ? { kind: 'none' } : { kind: 'model', key: own };
}

/** textures R24: the image in force for one channel across the model: the override picture, else the model's own image, per material; one image on every material, or mixed, or none. */
export function describeImagesInForce(project: ProjectPictures, materials: readonly ImageMaterial[], channel: ImageChannel): ImageInForce {
  const each = materials.map((material) => imageOfMaterial(project, material, channel));
  const first = each[0];
  if (first === undefined || first.kind === 'none') return each.every((image) => image.kind === 'none') ? { kind: 'none' } : { kind: 'mixed' };
  return each.every((image) => sameImage(image, first)) ? first : { kind: 'mixed' };
}

export interface ImageReaders {
  readPicture(pictureId: string): Promise<DecodedImage>;
  readModelImage(materialIndex: number, channel: ImageChannel): Promise<DecodedImage>;
}

/** textures R25: the decoded image in force for one material and channel, at its own size; null when there is none or it cannot be decoded. */
export async function readImageInForce(project: ProjectPictures, materials: readonly ImageMaterial[], materialIndex: number, channel: ImageChannel, readers: ImageReaders): Promise<DecodedImage | null> {
  const material = materials.find((candidate) => candidate.materialIndex === materialIndex);
  if (material === undefined) return null;
  const image = imageOfMaterial(project, material, channel);
  try {
    if (image.kind === 'picture') return await readers.readPicture(image.id);
    if (image.kind === 'model') return await readers.readModelImage(materialIndex, channel);
  } catch {
    return null;
  }
  return null;
}

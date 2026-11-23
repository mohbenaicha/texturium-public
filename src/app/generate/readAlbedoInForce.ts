import type { PictureTarget } from '../../projects/ProjectStore';
import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import { describeImagesInForce, type ImageMaterial } from '../textures/imagesInForce';

interface ProjectPictures {
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
}

/** The one albedo in force on every material, as a file and its size; `id` is null for the model's own image. */
export interface AlbedoInForce {
  id: string | null;
  blob: Blob;
  width: number;
  height: number;
}

export interface AlbedoReaders {
  readPictureBlob(blobKey: string): Promise<Blob | null>;
  readModelAlbedo?(materialIndex: number): Promise<{ blob: Blob; width: number; height: number } | null>; // absent: the model's own image cannot be read
}

export type AlbedoReadOutcome = { ok: true; value: AlbedoInForce } | { ok: false; reason: 'none' | 'unreadable' };

/** A material of the shown model as a run names it: where pictures go, and the images the model file itself carries (absent: none). */
export type SourceMaterial = PictureTarget & { ownImages?: ImageMaterial['ownImages'] };

const toImageMaterials = (materials: readonly SourceMaterial[]): ImageMaterial[] => materials.map((material) => ({ materialIndex: material.materialIndex, materialName: material.materialName, ownImages: material.ownImages ?? {} }));

/**
 * normal-map R7, mask-generation R4, textures R24: the albedo that is in force on every material (an override picture, or the model's own image on all of them),
 * read from the store or the model. Mixed, none or unreadable gives no value.
 */
export async function readAlbedoInForce(project: ProjectPictures, materials: readonly SourceMaterial[], readers: AlbedoReaders): Promise<AlbedoReadOutcome> {
  const inForce = describeImagesInForce(project, toImageMaterials(materials), 'albedo');
  if (inForce.kind === 'picture') {
    const picture = project.pictures.find((candidate) => candidate.id === inForce.id);
    if (picture === undefined) return { ok: false, reason: 'none' };
    const blob = await readers.readPictureBlob(picture.blobKey);
    return blob === null ? { ok: false, reason: 'unreadable' } : { ok: true, value: { id: picture.id, blob, width: picture.width, height: picture.height } };
  }
  if (inForce.kind === 'model') {
    const materialIndex = Number(inForce.key.split(':')[0]);
    const own = readers.readModelAlbedo === undefined ? null : await readers.readModelAlbedo(materialIndex).catch(() => null);
    return own === null ? { ok: false, reason: 'unreadable' } : { ok: true, value: { id: null, ...own } };
  }
  return { ok: false, reason: 'none' };
}

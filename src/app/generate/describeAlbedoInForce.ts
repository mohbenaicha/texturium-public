import type { ModelMaterialRecord, ModelTextureRecord } from '../../viewport';
import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import { describeImagesInForce, type ImageInForce } from '../textures/imagesInForce';
import { ownImagesOf } from '../textures/modelImageReaders';

interface ProjectPictures {
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
}

/**
 * normal-map R2, textures R24: the albedo image in force across the model's materials (an override picture, the model's own image, mixed or none), and whether
 * that one image is square (null when there is not exactly one image in force).
 */
export function describeAlbedoInForce(project: ProjectPictures, materials: readonly ModelMaterialRecord[], textures: readonly ModelTextureRecord[]): { inForce: ImageInForce; square: boolean | null } {
  const inForce = describeImagesInForce(project, ownImagesOf(textures, materials), 'albedo');
  return { inForce, square: isSquare(inForce, project, textures) };
}

function isSquare(inForce: ImageInForce, project: ProjectPictures, textures: readonly ModelTextureRecord[]): boolean | null {
  if (inForce.kind === 'picture') {
    const picture = project.pictures.find((candidate) => candidate.id === inForce.id);
    return picture === undefined ? null : picture.width === picture.height;
  }
  if (inForce.kind === 'model') {
    const [materialIndex] = inForce.key.split(':');
    const own = textures.find((texture) => texture.channel === 'albedo' && String(texture.materialIndex) === materialIndex);
    return own === undefined ? null : own.width === own.height;
  }
  return null;
}

/** A key that changes when the albedo in force or its squareness does. */
export const albedoSceneKey = (scene: { inForce: ImageInForce; square: boolean | null }): string => `${scene.inForce.kind}:${'id' in scene.inForce ? scene.inForce.id : 'key' in scene.inForce ? scene.inForce.key : ''}:${String(scene.square)}`;

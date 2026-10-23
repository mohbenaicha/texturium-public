import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { ModelTextureRecord } from '../../viewport';

// Mode R32: the project's bakes as Textures-tab entries, each a section of its own (negative material indexes never meet a model material).
export function listBakedTextures(project: ProjectRecord, readBlob: ProjectStore['readBlob']): ModelTextureRecord[] {
  const baked = project.textures.filter((texture) => texture.source === 'baked');
  return baked.map((texture, position) => ({
    materialName: baked.length === 1 ? 'Baked texture' : `Baked texture ${position + 1}`,
    materialIndex: -(position + 1),
    channel: texture.channel,
    width: texture.width,
    height: texture.height,
    colorSpace: texture.colorSpace,
    bytes: async () => {
      const blob = await readBlob(project.id, texture.blobKey);
      if (blob === null) throw new Error('The baked texture file is missing.');
      return blob;
    },
  }));
}

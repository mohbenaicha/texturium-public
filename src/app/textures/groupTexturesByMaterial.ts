import type { ModelTextureRecord } from '../../viewport';

export interface TextureEntry {
  info: ModelTextureRecord;
  index: number; // position in the model's texture list
}

export interface MaterialGroup {
  materialName: string;
  entries: TextureEntry[];
}

// One group per material, in the order the model lists them; two materials that share a name stay apart because they differ in `materialIndex`.
export function groupTexturesByMaterial(textures: ModelTextureRecord[]): MaterialGroup[] {
  const groups = new Map<number, MaterialGroup>();
  textures.forEach((info, index) => {
    const group = groups.get(info.materialIndex);
    if (group) group.entries.push({ info, index });
    else groups.set(info.materialIndex, { materialName: info.materialName, entries: [{ info, index }] });
  });
  return [...groups.values()];
}

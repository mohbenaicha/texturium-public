import type { TextureInfo } from '../../viewport';

export interface TextureEntry {
  info: TextureInfo;
  index: number; // position in the model's texture list
}

export interface MaterialGroup {
  materialName: string;
  entries: TextureEntry[];
}

// Pictures of one material sit next to each other in the list; a new group starts when the name changes or a channel repeats (two materials sharing a name).
export function groupTexturesByMaterial(textures: TextureInfo[]): MaterialGroup[] {
  const groups: MaterialGroup[] = [];
  textures.forEach((info, index) => {
    const last = groups[groups.length - 1];
    const continues = last !== undefined && last.materialName === info.materialName && !last.entries.some((entry) => entry.info.channel === info.channel);
    if (continues) last.entries.push({ info, index });
    else groups.push({ materialName: info.materialName, entries: [{ info, index }] });
  });
  return groups;
}

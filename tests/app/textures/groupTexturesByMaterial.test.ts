import { describe, expect, it } from 'vitest';
import { groupTexturesByMaterial } from '../../../src/app/textures/groupTexturesByMaterial';
import type { ModelTextureRecord, TextureChannel } from '../../../src/viewport';

const texture = (materialName: string, materialIndex: number, channel: TextureChannel): ModelTextureRecord => ({
  materialName, materialIndex, channel, width: 512, height: 512, colorSpace: 'srgb', bytes: async () => new Blob(['png']), thumbnail: async () => new Blob(['small']),
});

describe('groupTexturesByMaterial', () => {
  it('viewport-layout R6 returns no sections for a model without textures', () => {
    expect(groupTexturesByMaterial([])).toEqual([]);
  });

  it('viewport-layout R6 puts the channels of one material in one section, keeping each picture position in the model list', () => {
    const textures = [texture('Skin', 0, 'albedo'), texture('Cloth', 1, 'albedo'), texture('Skin', 0, 'normal')];
    const groups = groupTexturesByMaterial(textures);
    expect(groups.map((group) => group.materialName)).toEqual(['Skin', 'Cloth']);
    expect(groups[0]?.entries.map((entry) => [entry.index, entry.info.channel])).toEqual([[0, 'albedo'], [2, 'normal']]);
    expect(groups[1]?.entries.map((entry) => [entry.index, entry.info.channel])).toEqual([[1, 'albedo']]);
    expect(groups[0]?.entries[0]?.info).toBe(textures[0]);
  });

  it('viewport-layout R6 keeps two materials that share a name in separate sections', () => {
    const groups = groupTexturesByMaterial([texture('Metal', 3, 'albedo'), texture('Metal', 7, 'albedo')]);
    expect(groups.map((group) => group.entries.length)).toEqual([1, 1]);
    expect(groups.map((group) => group.materialName)).toEqual(['Metal', 'Metal']);
  });

  it('viewport-layout R6 orders sections by first appearance in the model list, not by material index', () => {
    const groups = groupTexturesByMaterial([texture('B', 5, 'albedo'), texture('A', 2, 'albedo')]);
    expect(groups.map((group) => group.materialName)).toEqual(['B', 'A']);
  });
});

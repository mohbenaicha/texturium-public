import { describe, expect, it, vi } from 'vitest';
import { listBakedTextures } from '../../../src/app/textures/listBakedTextures';
import type { ProjectRecord, TextureRecord } from '../../../src/projects/records/projectRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

const texture = (source: TextureRecord['source'], blobKey: string, setId?: string): TextureRecord => ({
  materialName: source === 'baked' ? '' : 'Skin', channel: 'albedo', blobKey, width: 1024, height: 1024, colorSpace: 'srgb', source, ...(setId === undefined ? {} : { setId }),
});
const project = (textures: TextureRecord[]): ProjectRecord => ({ ...sampleProjectRecord(), textures });

describe('listBakedTextures (mode R32)', () => {
  it('R32 lists only the baked textures, one section each, apart from every model material', () => {
    const infos = listBakedTextures(project([texture('file', 'textures/skin.png'), texture('baked', 'sets/a/bake-1.png', 'a'), texture('baked', 'sets/b/bake-2.png', 'b')]), vi.fn());
    expect(infos.map((info) => [info.materialName, info.materialIndex, info.channel, info.width, info.colorSpace])).toEqual([
      ['Baked texture 1', -1, 'albedo', 1024, 'srgb'],
      ['Baked texture 2', -2, 'albedo', 1024, 'srgb'],
    ]);
  });

  it('R32 a single bake is named without a number', () => {
    expect(listBakedTextures(project([texture('baked', 'sets/a/bake-1.png', 'a')]), vi.fn())[0]?.materialName).toBe('Baked texture');
  });

  it('R32 the picture is read from the store on request, and a missing file is an error', async () => {
    const png = new Blob(['png']);
    const readBlob = vi.fn(async (_projectId: string, key: string) => (key === 'sets/a/bake-1.png' ? png : null));
    const [present] = listBakedTextures(project([texture('baked', 'sets/a/bake-1.png', 'a')]), readBlob);
    expect(readBlob).not.toHaveBeenCalled();
    expect(await present!.bytes()).toBe(png);
    expect(readBlob).toHaveBeenCalledWith(sampleProjectRecord().id, 'sets/a/bake-1.png');
    const [missing] = listBakedTextures(project([texture('baked', 'sets/x/bake-9.png', 'x')]), readBlob);
    await expect(missing!.bytes()).rejects.toThrow('missing');
  });

  it('R32 a project with no bakes gives an empty list', () => {
    expect(listBakedTextures(project([texture('file', 'textures/skin.png')]), vi.fn())).toEqual([]);
  });
});

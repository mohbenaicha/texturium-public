import { describe, expect, it, vi } from 'vitest';
import { createImageReaders, extractChannelAsGrey, ownImagesOf } from '../../../src/app/textures/modelImageReaders';

const texture = (materialIndex: number, channel: string) => ({ materialIndex, materialName: `M${materialIndex}`, channel, width: 1, height: 1, colorSpace: '', bytes: async () => new Blob(['png']), thumbnail: async () => new Blob() });

describe('ownImagesOf (textures R24)', () => {
  it('textures R24 lists the model\'s own albedo, normal, rough and metal image of each material by a key, and leaves occlusion out', () => {
    const materials = [{ index: 0, name: 'Body' }, { index: 1, name: 'Eyes' }];
    const own = ownImagesOf([texture(0, 'albedo'), texture(0, 'occlusion'), texture(0, 'rough'), texture(1, 'metal')] as never, materials);
    expect(own).toEqual([
      { materialIndex: 0, materialName: 'Body', ownImages: { albedo: '0:albedo', rough: '0:rough' } },
      { materialIndex: 1, materialName: 'Eyes', ownImages: { metal: '1:metal' } },
    ]);
  });
});

describe('extractChannelAsGrey (textures R25)', () => {
  it('textures R25 glTF packs roughness in green and metalness in blue: the chosen byte becomes the grey of the picture', () => {
    const image = { width: 2, height: 1, data: Uint8ClampedArray.from([10, 20, 30, 255, 40, 50, 60, 255]) };
    expect([...extractChannelAsGrey(image, 1).data]).toEqual([20, 20, 20, 255, 50, 50, 50, 255]);
    expect([...extractChannelAsGrey(image, 2).data]).toEqual([30, 30, 30, 255, 60, 60, 60, 255]);
  });
});

describe('createImageReaders (textures R25)', () => {
  const decoded = { width: 1, height: 1, data: Uint8ClampedArray.from([7, 8, 9, 255]) };
  it('textures R25 a picture is read from the project store by its blob key, a rough or metal file image through its packed channel, an albedo one as it is', async () => {
    const readBlob = vi.fn(async () => new Blob(['x']));
    const readers = createImageReaders({ readPictureBlob: readBlob, textures: [texture(0, 'albedo'), texture(0, 'rough'), texture(0, 'metal')] as never, decode: async () => decoded });
    expect(await readers.readPicture('pic-1')).toEqual(decoded);
    expect(readBlob).toHaveBeenCalledWith('pic-1');
    expect([...(await readers.readModelImage(0, 'albedo')).data]).toEqual([7, 8, 9, 255]);
    expect([...(await readers.readModelImage(0, 'rough')).data]).toEqual([8, 8, 8, 255]);
    expect([...(await readers.readModelImage(0, 'metal')).data]).toEqual([9, 9, 9, 255]);
  });

  it('textures R25 a picture whose file is missing and a model image that is not there both throw, so the caller treats the image as absent', async () => {
    const readers = createImageReaders({ readPictureBlob: async () => null, textures: [], decode: async () => decoded });
    await expect(readers.readPicture('gone')).rejects.toThrow();
    await expect(readers.readModelImage(3, 'albedo')).rejects.toThrow();
  });
});

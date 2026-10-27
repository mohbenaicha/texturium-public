import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { downloadPictureFile, downloadPicturesZip, type PictureFile } from '../../../src/app/textures/downloadPictures';

const file = (name: string, text: string): PictureFile => ({ name, read: async () => new Blob([text]) });

describe('downloadPictures (textures R8, R10, R11)', () => {
  it('textures R8 one picture is saved under its name and the call reports no problem', async () => {
    const save = vi.fn();
    expect(await downloadPictureFile(file('albedo-x.png', 'png'), save)).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('albedo-x.png');
    expect(await blob.text()).toBe('png');
  });

  it('textures R13 a picture that cannot be read saves nothing and says so', async () => {
    const save = vi.fn();
    const message = await downloadPictureFile({ name: 'a.png', read: () => Promise.reject(new Error('gone')) }, save);
    expect(message).toBe('A picture could not be read, so nothing was downloaded.');
    expect(save).not.toHaveBeenCalled();
  });

  it('textures R10 several pictures are saved as one zip with the given name, each picture once', async () => {
    const save = vi.fn();
    expect(await downloadPicturesZip([file('a.png', '1'), file('b.png', '2')], 'Table-active.zip', save)).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('Table-active.zip');
    const unpacked = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(unpacked)).toEqual(['a.png', 'b.png']);
  });

  it('textures R11 a zip with a picture that cannot be read is not saved at all', async () => {
    const save = vi.fn();
    const message = await downloadPicturesZip([file('a.png', '1'), { name: 'b.png', read: () => Promise.reject(new Error('gone')) }], 'x.zip', save);
    expect(message).toBe('A picture could not be read, so nothing was downloaded.');
    expect(save).not.toHaveBeenCalled();
  });

  it('textures R10 a zip of nothing is refused with a message instead of an empty file', async () => {
    const save = vi.fn();
    expect(await downloadPicturesZip([], 'x.zip', save)).toBe('There are no pictures to download.');
    expect(save).not.toHaveBeenCalled();
  });
});

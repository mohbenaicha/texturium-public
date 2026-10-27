import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { writePicturesZip } from '../../../src/projects/zip/writePicturesZip';

function collectingSink(): { sink: WritableStream<Uint8Array>; bytes: () => Uint8Array } {
  const chunks: Uint8Array[] = [];
  return {
    sink: new WritableStream<Uint8Array>({ write: (chunk) => void chunks.push(chunk.slice()) }),
    bytes: () => {
      const all = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        all.set(chunk, at);
        at += chunk.length;
      }
      return all;
    },
  };
}

const file = (name: string, text: string): { name: string; blob: Blob } => ({ name, blob: new Blob([text]) });
const names = (bytes: Uint8Array): string[] => Object.keys(unzipSync(bytes));

describe('writePicturesZip (textures R8, R10, R11)', () => {
  it('textures R10 writes every file under its name with its own bytes', async () => {
    const { sink, bytes } = collectingSink();
    const result = await writePicturesZip([file('albedo-1.png', 'one'), file('normal-2.png', 'two')], sink);
    expect(result.ok).toBe(true);
    const unpacked = unzipSync(bytes());
    expect(Object.keys(unpacked)).toEqual(['albedo-1.png', 'normal-2.png']);
    expect(new TextDecoder().decode(unpacked['albedo-1.png'])).toBe('one');
    expect(new TextDecoder().decode(unpacked['normal-2.png'])).toBe('two');
  });

  it('textures R10 a name that repeats gets a -2, -3 suffix before the extension', async () => {
    const { sink, bytes } = collectingSink();
    await writePicturesZip([file('Body-albedo.png', 'a'), file('Body-albedo.png', 'b'), file('Body-albedo.png', 'c')], sink);
    expect(names(bytes())).toEqual(['Body-albedo.png', 'Body-albedo-2.png', 'Body-albedo-3.png']);
  });

  it('textures R10 a suffixed name that collides with a real name is moved on again', async () => {
    const { sink, bytes } = collectingSink();
    await writePicturesZip([file('a.png', '1'), file('a-2.png', '2'), file('a.png', '3')], sink);
    expect(names(bytes())).toEqual(['a.png', 'a-2.png', 'a-3.png']);
  });

  it('textures R10 a slash or .. in a name cannot leave the zip root or make a folder', async () => {
    const { sink, bytes } = collectingSink();
    await writePicturesZip([file('../evil/albedo.png', 'x'), file('a/b..c.png', 'y')], sink);
    const written = names(bytes());
    expect(written).toHaveLength(2);
    for (const name of written) {
      expect(name).not.toContain('/');
      expect(name).not.toContain('..');
    }
  });

  it('textures R10 no files writes an empty but valid zip', async () => {
    const { sink, bytes } = collectingSink();
    expect((await writePicturesZip([], sink)).ok).toBe(true);
    expect(names(bytes())).toEqual([]);
  });

  it('textures R10 a sink that fails gives an aborted result instead of a throw', async () => {
    const sink = new WritableStream<Uint8Array>({ write: () => Promise.reject(new Error('disk full')) });
    const result = await writePicturesZip([file('a.png', 'x')], sink);
    expect(result).toMatchObject({ ok: false, error: { code: 'aborted' } });
  });
});

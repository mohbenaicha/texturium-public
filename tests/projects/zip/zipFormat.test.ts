import { describe, expect, it } from 'vitest';
import { decodeBrushTiles, encodeBrushTiles } from '../../../src/projects/zip/brushTilesFile';
import { classifyEntryPath, referencedBlobKeys } from '../../../src/projects/zip/zipFormat';
import { brushTile, sampleNewProject, sampleNewSet } from '../store/storeFixtures';

describe('brush tiles file', () => {
  it('R2 tiles of several sets round-trip with their set, layer, position and values', () => {
    const tiles = [{ setId: 'set-1', ...brushTile(0, 3, 4, 0x3800) }, { setId: 'set-1', ...brushTile(5, 0, 1, 0x4000) }, { setId: 'sét-é', ...brushTile(2, 70000, 9, 1) }];
    const decoded = decodeBrushTiles(encodeBrushTiles(tiles));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.map((tile) => [tile.setId, tile.layerIndex, tile.tx, tile.ty, tile.size, tile.halfFloats[0], tile.halfFloats[4095]])).toEqual([
      ['set-1', 0, 3, 4, 64, 0x3800, 0x3800],
      ['set-1', 5, 0, 1, 64, 0x4000, 0x4000],
      ['sét-é', 2, 70000, 9, 64, 1, 1],
    ]);
  });

  it('R2 no tiles is an empty file that decodes to no tiles', () => {
    expect(encodeBrushTiles([]).byteLength).toBe(0);
    expect(decodeBrushTiles(new Uint8Array(0))).toEqual({ ok: true, value: [] });
  });

  it('R2 a cut-off or oversized length is corrupt rather than read past the end', () => {
    const whole = encodeBrushTiles([{ setId: 'a', ...brushTile(0, 0, 0, 0x3800) }]);
    for (const length of [1, 2, 3, 10, whole.byteLength - 1]) expect(decodeBrushTiles(whole.slice(0, length))).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    const lying = whole.slice();
    new DataView(lying.buffer).setUint16(0, 60000, true); // a set id length that runs past the file
    expect(decodeBrushTiles(lying)).toMatchObject({ ok: false, error: { code: 'corrupt' } });
  });
});

describe('zip entry paths', () => {
  it('R2 the five entry kinds are told apart', () => {
    expect(classifyEntryPath('manifest.json')).toEqual({ kind: 'manifest' });
    expect(classifyEntryPath('project.json')).toEqual({ kind: 'project' });
    expect(classifyEntryPath('brushTiles.bin')).toEqual({ kind: 'tiles' });
    expect(classifyEntryPath('sets/set-1.json')).toEqual({ kind: 'set', setId: 'set-1' });
    expect(classifyEntryPath('blobs/textures/Body-albedo.png')).toEqual({ kind: 'blob', key: 'textures/Body-albedo.png' });
  });

  it('R2 anything else is refused: dot segments, backslashes, absolute paths, drive letters, empty parts, unknown names and unsafe set ids', () => {
    for (const path of ['../x.json', 'blobs/../x', 'blobs/a/../b', '/project.json', 'blobs//x', 'blobs/a\\b', 'C:/x', 'blobs/', 'sets/a/b.json', 'sets/..json', 'sets/a b.json', 'other.txt', 'blobs/x\0y', 'sets/.json', '']) {
      expect(classifyEntryPath(path), path).toBeNull();
    }
  });
});

describe('files a project points to', () => {
  it('R2 the model, textures, reference images, and each set\'s returned image and bake, once each', () => {
    const project = {
      ...sampleProjectRecord(),
      textures: [
        { materialName: 'Body', channel: 'albedo' as const, blobKey: 'textures/Body-albedo.png', width: 1, height: 1, colorSpace: 'srgb' as const, source: 'file' as const },
        { materialName: '', channel: 'albedo' as const, blobKey: 'sets/set-1/bake-b1.png', width: 1, height: 1, colorSpace: 'srgb' as const, source: 'baked' as const, setId: 'set-1' },
      ],
    };
    project.generate.referenceImages = [{ id: 'r1', blobKey: 'refs/r1.png', name: 'ref', width: 1, height: 1 }];
    const set = { ...sampleNewSet('set-1'), schemaVersion: 1, projectId: 'p', baked: { textureKey: 'sets/set-1/bake-b1.png', sizePx: 1, at: '2026-10-18T10:00:00.000Z' } };
    expect(referencedBlobKeys(project, [set]).sort()).toEqual(['model.glb', 'refs/r1.png', 'sets/set-1/bake-b1.png', 'sets/set-1/returned.png', 'textures/Body-albedo.png']);
  });
});

function sampleProjectRecord() {
  const input = sampleNewProject();
  return { schemaVersion: 1, id: 'p', name: input.name, createdAt: '2026-10-18T10:00:00.000Z', updatedAt: '2026-10-18T10:00:00.000Z', mesh: input.mesh, modelBlobKey: 'model.glb', textures: [], generate: { ...input.generate }, setIds: ['set-1'] };
}

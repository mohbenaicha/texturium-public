import { BufferAttribute, BufferGeometry, type Material } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createStartReaders } from '../../../src/app/host/createStartReaders';

const SIZE = 8;
function quadMesh(material: Material, hidden?: Uint8Array) {
  const full = new BufferGeometry();
  full.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  full.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  full.setIndex(new BufferAttribute(Uint32Array.from([0, 1, 2, 3, 2, 1]), 1));
  return { mesh: { material }, sourceMaterial: material, full, ordinal: 0, hidden };
}

const RED_2X2 = { width: 2, height: 2, data: new Uint8ClampedArray(16).map((_, k) => (k % 4 === 0 || k % 4 === 3 ? 255 : 0)) };
const redAlbedoTexture = [{ materialIndex: 0, channel: 'albedo', width: 2, height: 2, bytes: async () => new Blob(['png']) }];

function setup({ hidden, textures = [], loaded = true, masks, decode }: { hidden?: Uint8Array; textures?: unknown[]; loaded?: boolean; masks?: unknown; decode?: (blob: Blob) => Promise<typeof RED_2X2> } = {}) {
  const material = { name: 'Body', roughness: 0.4, metalness: 0.1 } as unknown as Material;
  const asset = { meshes: [quadMesh(material, hidden)], sourceMaterials: [material], materials: [{ index: 0, name: 'Body' }], textures };
  const store = {
    loadProject: vi.fn(async () => (loaded ? { ok: true as const, value: { pictures: [], slots: [], masks } } : { ok: false as const, error: { code: 'not-found', message: 'x' } })),
    readBlob: vi.fn(async () => null),
  };
  return { readers: createStartReaders({ store: store as never, projectId: 'p1', asset: () => asset as never, ...(decode === undefined ? {} : { decode }) }), store, asset };
}

describe('createStartReaders (engine R56, R57, mask-mode R14, mesh edit R30)', () => {
  it('engine R56 with no albedo on any material there is no albedo start', async () => {
    expect(await setup().readers.readAlbedoStart(SIZE)).toBeNull();
  });

  it('engine R56 the albedo in force becomes a start of exactly the size asked for (the bake size), filled from the model image', async () => {
    const { readers } = setup({ textures: redAlbedoTexture, decode: async () => RED_2X2 });
    for (const size of [4, SIZE, 16]) {
      const start = await readers.readAlbedoStart(size);
      expect(start).toMatchObject({ width: size, height: size });
      expect(start!.data).toHaveLength(size * size * 4);
      expect([...start!.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]); // the quad covers the whole UV square, so texel 0 is the model's red
      const last = (size * size - 1) * 4;
      expect([...start!.data.subarray(last, last + 4)]).toEqual([255, 0, 0, 255]);
    }
  });

  it('engine R56 an albedo image that cannot be decoded leaves no start (the caller then bakes from black, and says nothing is in force)', async () => {
    const { readers } = setup({ textures: redAlbedoTexture, decode: async () => { throw new Error('bad png'); } });
    expect(await readers.readAlbedoStart(SIZE)).toBeNull();
  });

  it('mask-mode R14 with no rough or metal image a material contributes its flat factor, at the bake size', async () => {
    const { readers } = setup();
    const { rough, metal } = await readers.readStartMaps(SIZE);
    expect(rough).toMatchObject({ width: SIZE, height: SIZE, channels: 1 });
    expect(rough.data[0]).toBe(Math.round(0.4 * 255));
    expect(metal.data[SIZE * SIZE - 1]).toBe(Math.round(0.1 * 255));
  });

  it('mask-mode R14 a project that cannot be read leaves the flat factors (no image is in force)', async () => {
    const { rough } = await setup({ loaded: false }).readers.readStartMaps(SIZE);
    expect(rough.data[0]).toBe(Math.round(0.4 * 255));
  });

  it('mesh edit R30 nothing hidden gives no mask; a hidden triangle gives the mask at the asked size', () => {
    expect(setup().readers.hiddenTexelsFor(SIZE)).toBeNull();
    const mask = setup({ hidden: Uint8Array.from([1, 0]) }).readers.hiddenTexelsFor(SIZE)!;
    expect(mask).toHaveLength(SIZE * SIZE);
    expect(mask[0]).toBe(1);
    expect(mask[SIZE * SIZE - 1]).toBe(0);
  });

  it('mesh edit R30 triangles hidden after the first read are in the next hidden-texel mask (the layout is read from the shown model each time)', () => {
    const { readers, asset } = setup();
    expect(readers.hiddenTexelsFor(SIZE)).toBeNull();
    asset.meshes[0]!.hidden = Uint8Array.from([1, 0]);
    expect(readers.hiddenTexelsFor(SIZE)![0]).toBe(1);
    asset.meshes[0]!.hidden = undefined;
    expect(readers.hiddenTexelsFor(SIZE)).toBeNull(); // unhidden again: nothing is protected any more
  });

  it('engine R56 after new UVs the start is laid out with the new UVs, not the ones the reader first saw', async () => {
    const { readers, asset } = setup({ textures: redAlbedoTexture, decode: async () => RED_2X2 });
    const first = (await readers.readAlbedoStart(SIZE))!;
    expect([...first.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    // Generate UV: the quad now covers only the lower-left quarter of the UV square; texel 0 is still covered, the far corner is not
    asset.meshes[0]!.full.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 0.25, 0, 0, 0.25, 0.25, 0.25]), 2));
    const second = (await readers.readAlbedoStart(SIZE))!;
    const far = (SIZE * SIZE - 1) * 4;
    expect([...first.data.subarray(far, far + 4)]).toEqual([255, 0, 0, 255]);
    expect([...second.data.subarray(far, far + 4)]).toEqual([0, 0, 0, 255]); // no triangle there now: black, not the old layout's red
  });

  it('engine R57 a project with no masks has no existing labels', async () => {
    expect(await setup().readers.readExistingLabels()).toBeNull();
  });

  it('engine R57 masks whose labels file is missing have no existing labels either', async () => {
    const { readers } = setup({ masks: { labelsBlobKey: 'masks/a.png', core: { palette: [{ label: 0, hex: '#ff0000' }] } } });
    expect(await readers.readExistingLabels()).toBeNull();
  });
});

import { BufferAttribute, BufferGeometry, MeshBasicMaterial, Scene, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCameraRig } from '../../src/viewport/cameraRig';
import { createModelHost } from '../../src/viewport/modelHost';
import { DEFAULT_VIEWPORT_SETTINGS } from '../../src/viewport/viewportSettings';
import { buildTriangleGlb } from './glbBuilder';

// What the model host carries across geometry swaps, model loads and unloads: its overlays, the geometry lock and the pictures laid over the model.

afterEach(() => vi.useRealTimers());

function setup() {
  const scene = new Scene();
  const rig = createCameraRig(1);
  rig.resetView();
  const invalidate = vi.fn();
  const onFramed = vi.fn();
  const onBounds = vi.fn();
  const host = createModelHost({ scene, rig, invalidate, onFramed, onBounds, settings: DEFAULT_VIEWPORT_SETTINGS });
  return { scene, invalidate, onFramed, onBounds, host };
}

// A quad of two triangles from x to x + 1 (four vertices, six indices).
function quadGeometry(x: number): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0]), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from([0, 1, 2, 0, 2, 3]), 1));
  return geometry;
}

type Kind = 'model' | 'wire' | 'flash' | 'mask';

const kindOf = (object: Object3D): Kind => {
  if (object.userData['isFlashOverlay'] === true) return 'flash';
  if (object.userData['isMaskOverlay'] === true) return 'mask';
  return object.userData['isWireframeOverlay'] === true ? 'wire' : 'model';
};

const meshesOf = (scene: Scene, kind: Kind): Mesh[] => {
  const found: Mesh[] = [];
  scene.traverse((object) => {
    if ((object as Mesh).isMesh && kindOf(object) === kind) found.push(object as Mesh);
  });
  return found;
};

const expectOneCopyPerMesh = (scene: Scene, kind: 'wire' | 'mask'): void => {
  const models = meshesOf(scene, 'model');
  const copies = meshesOf(scene, kind);
  expect(copies).toHaveLength(models.length);
  copies.forEach((copy, i) => {
    expect(copy.parent).toBe(models[i]);
    expect(copy.geometry).toBe(models[i]!.geometry);
  });
};

const MASKS = { labels: new Uint8Array([0, 1, 1, 0]), size: 2, palette: [{ hex: '#ff0000' }, { hex: '#00ff00' }], on: true, opacity: 0.5, highlight: null };
const replacementOf = (full: BufferGeometry) => [{ ordinal: 0, full, hidden: undefined }];

const fakeBitmap = (): ImageBitmap & { close: ReturnType<typeof vi.fn> } => ({ width: 2, height: 2, close: vi.fn() }) as never;
const sourceMaterial = (host: ReturnType<typeof setup>['host']): MeshStandardMaterial => host.asset()!.sourceMaterials[0] as MeshStandardMaterial;

describe('model host: overlays across geometry swaps and loads', () => {
  it('viewport-layout R30 mask-mode R20 after replaceGeometry the wireframe and the mask copies draw the new geometry, one per mesh', async () => {
    const { scene, host } = setup();
    await host.load(buildTriangleGlb());
    host.setSettings({ wireframe: true });
    host.setMaskOverlay(MASKS);
    const replacement = quadGeometry(3);

    host.replaceGeometry(replacementOf(replacement));

    expect(meshesOf(scene, 'model')[0]!.geometry).toBe(replacement);
    expectOneCopyPerMesh(scene, 'wire');
    expectOneCopyPerMesh(scene, 'mask');
  });

  it('viewport-layout R30 mask-mode R20 after refreshGeometry (geometry swapped by the caller) the copies follow it', async () => {
    const { scene, host, invalidate } = setup();
    await host.load(buildTriangleGlb());
    host.setSettings({ wireframe: true });
    host.setMaskOverlay(MASKS);
    meshesOf(scene, 'model')[0]!.geometry = quadGeometry(9);
    invalidate.mockClear();

    host.refreshGeometry();

    expectOneCopyPerMesh(scene, 'wire');
    expectOneCopyPerMesh(scene, 'mask');
    expect(invalidate).toHaveBeenCalled();
  });

  it('mask-mode R20 viewport-layout R14 a second model loaded over the first shows the masks and keeps the wireframe setting', async () => {
    const { scene, host } = setup();
    await host.load(buildTriangleGlb());
    host.setSettings({ wireframe: true });
    host.setMaskOverlay(MASKS);
    const first = host.root()!;

    await host.load(buildTriangleGlb());

    expect(host.root()).not.toBe(first);
    expect(scene.children).toEqual([host.root()]);
    expectOneCopyPerMesh(scene, 'wire');
    expectOneCopyPerMesh(scene, 'mask');
    expect(first.getObjectByProperty('type', 'Mesh')!.children).toEqual([]); // the old model kept no copy
    expect(host.settings().wireframe).toBe(true);
  });

  it('mode R16 a flash that is up leaves no copy after replaceGeometry', async () => {
    const { scene, host } = setup();
    await host.load(buildTriangleGlb());
    host.setFlashMaterial(new MeshBasicMaterial({ transparent: true }));
    expect(meshesOf(scene, 'flash')).toHaveLength(1);

    host.replaceGeometry(replacementOf(quadGeometry(0)));

    expect(meshesOf(scene, 'flash')).toHaveLength(0);
  });

  it('mask-mode R20 the bounds are reported only once the swapped geometry has its copies and the asset its new bounds', async () => {
    const { scene, host, onBounds } = setup();
    await host.load(buildTriangleGlb());
    host.setMaskOverlay(MASKS);
    const replacement = quadGeometry(20);
    const seen: unknown[] = [];
    onBounds.mockImplementation(() => seen.push(meshesOf(scene, 'mask')[0]?.geometry === replacement, host.asset()!.bounds.center.x));

    host.replaceGeometry(replacementOf(replacement));

    expect(seen).toEqual([true, 20.5]);
  });

  it('mask-mode R20 viewport-layout R14 a load adds the model with its overlays, then reports the bounds, then the framing', async () => {
    const { scene, host, onBounds, onFramed } = setup();
    host.setSettings({ wireframe: true });
    host.setMaskOverlay(MASKS);
    const order: string[] = [];
    onBounds.mockImplementation(() => order.push(`bounds copies=${meshesOf(scene, 'wire').length},${meshesOf(scene, 'mask').length}`));
    onFramed.mockImplementation(() => order.push('framed'));

    await host.load(buildTriangleGlb());

    expect(order).toEqual(['bounds copies=1,1', 'framed']);
  });
});

describe('model host: the geometry lock', () => {
  it('mesh edit R2 while locked a changed smooth angle leaves swapped geometry alone, and unlocking applies it', async () => {
    vi.useFakeTimers();
    const { scene, host } = setup();
    await host.load(buildTriangleGlb());
    const drawn = (): BufferGeometry => meshesOf(scene, 'model')[0]!.geometry;
    const original = drawn();

    host.lockGeometry(true);
    host.setSettings({ smoothAngleDeg: 30 });
    vi.advanceTimersByTime(500);
    expect(drawn()).toBe(original);

    const replacement = quadGeometry(7);
    host.replaceGeometry(replacementOf(replacement));
    vi.advanceTimersByTime(500);
    expect(drawn()).toBe(replacement);

    host.lockGeometry(false);
    vi.advanceTimersByTime(500);
    expect(drawn()).not.toBe(replacement);
    expect(drawn().getAttribute('normal')).toBeDefined();
  });

  it('mesh edit R2 locking drops a smoothing that was already waiting', async () => {
    vi.useFakeTimers();
    const { scene, host } = setup();
    await host.load(buildTriangleGlb());
    const original = meshesOf(scene, 'model')[0]!.geometry;

    host.setSettings({ smoothAngleDeg: 30 });
    host.lockGeometry(true);
    vi.advanceTimersByTime(500);

    expect(meshesOf(scene, 'model')[0]!.geometry).toBe(original);
  });
});

describe('model host: pictures laid over the model', () => {
  async function withPicture() {
    const context = setup();
    await context.host.load(buildTriangleGlb());
    const material = sourceMaterial(context.host);
    material.color.set(0x336699);
    const bitmap = fakeBitmap();
    context.host.setMaterialPicture(0, 'albedo', { id: 'picture-1', bitmap });
    expect(material.map?.image).toBe(bitmap);
    return { ...context, material, bitmap };
  }

  it('textures R13 unload puts the file\'s map and factor back and closes the picture once', async () => {
    const { host, material, bitmap } = await withPicture();
    host.unload();
    host.unload();
    expect(material.map).toBeNull();
    expect(material.color.getHex()).toBe(0x336699);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('textures R13 the picture is released before the asset is disposed', async () => {
    const { host, material, bitmap } = await withPicture();
    const asset = host.asset()!;
    const seen: unknown[] = [];
    const dispose = asset.dispose.bind(asset);
    asset.dispose = () => {
      seen.push(material.map, bitmap.close.mock.calls.length);
      dispose();
    };
    host.unload();
    expect(seen).toEqual([null, 1]);
  });

  it('textures R13 no picture survives a load: the old model gets its map back and the new one shows its own', async () => {
    const { host, material, bitmap } = await withPicture();
    await host.load(buildTriangleGlb());
    expect(material.map).toBeNull();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(sourceMaterial(host).map).toBeNull();
    expect(host.replacePictureBitmap('picture-1', fakeBitmap())).toBe(false);
  });

  it('textures R13 a picture given to a later model is laid over that model', async () => {
    const { host } = setup();
    await host.load(buildTriangleGlb());
    await host.load(buildTriangleGlb());
    const bitmap = fakeBitmap();
    host.setMaterialPicture(0, 'albedo', { id: 'picture-2', bitmap });
    expect(sourceMaterial(host).map?.image).toBe(bitmap);
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  it.each(['before a model is loaded', 'after the model is unloaded'])('mask-bake-session R10 normal-reauthor R12 %s patching and replacing say false and leave the bitmap with the caller', async (when) => {
    const { host } = setup();
    if (when === 'after the model is unloaded') {
      await host.load(buildTriangleGlb());
      host.setMaterialPicture(0, 'albedo', { id: 'picture-1', bitmap: fakeBitmap() });
      host.unload();
    }
    const bitmap = fakeBitmap();
    const renderer = { copyTextureToTexture: vi.fn(), properties: { get: vi.fn(() => ({})) } };

    expect(host.replacePictureBitmap('picture-1', bitmap)).toBe(false);
    expect(host.patchPictureRects('picture-1', 2, [{ x0: 0, y0: 0, x1: 1, y1: 1, bytes: new Uint8Array([9]) }], renderer as never)).toBe(false);

    expect(bitmap.close).not.toHaveBeenCalled();
    expect(renderer.copyTextureToTexture).not.toHaveBeenCalled();
  });

  it('textures R13 with no model shown a picture given to the host is closed, and taking one off does nothing', () => {
    const { host } = setup();
    const bitmap = fakeBitmap();
    host.setMaterialPicture(0, 'albedo', { id: 'picture-1', bitmap });
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(() => host.setMaterialPicture(0, 'albedo', null)).not.toThrow();
  });
});

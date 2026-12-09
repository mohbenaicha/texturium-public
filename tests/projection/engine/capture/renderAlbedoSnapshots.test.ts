import { BufferGeometry, Color, Mesh, MeshBasicMaterial, SRGBColorSpace, type Scene, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { renderGreySnapshots } from '../../../../src/projection/engine/capture/renderGreySnapshots';
import { MASK_ATLAS_BACKGROUND } from '../../../../src/projection/engine/capture/captureTypes';
import type { TilePlacement } from '../../../../src/projection/engine/capture/layout/layoutTypes';
import { createCameraRecord } from '../../../support/fakeRenderer';

// A renderer that keeps what it was asked to draw and with which clear colour.
function createSpyRenderer() {
  const scenes: Scene[] = [];
  const clears: number[] = [];
  let clearColor = 0;
  const renderer = {
    autoClear: true,
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => null,
    getClearColor: (target: Color) => target.set(0),
    getClearAlpha: () => 0,
    setRenderTarget: () => undefined,
    setClearColor: (color: number) => void (clearColor = color),
    clear: () => void clears.push(clearColor),
    readRenderTargetPixels: () => undefined,
    render: (scene: Scene) => void scenes.push(scene),
  } as unknown as WebGLRenderer;
  return { renderer, scenes, clears };
}

const placement = (cameraIndex: number): TilePlacement => ({ cameraIndex, content: { x: 0, y: 0, w: 8, h: 8 }, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, window: { x: 0, y: 0, w: 1, h: 1 }, squarePx: 8 });
const bitmap = { width: 4, height: 4, close: () => undefined } as unknown as ImageBitmap;

describe('albedo snapshots (mask-generation R4)', () => {
  it('mask-generation R4 the tiles are drawn unlit from the albedo picture: a basic material with the picture as its map and no lights', () => {
    const spy = createSpyRenderer();
    const result = renderGreySnapshots(spy.renderer, new BufferGeometry(), [createCameraRecord('c0')], [placement(0)], 8, {}, { style: { kind: 'albedo', image: bitmap } });
    expect(result.ok).toBe(true);
    const scene = spy.scenes[0]!;
    const mesh = scene.children.find((child): child is Mesh => child instanceof Mesh)!;
    const material = mesh.material as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect(material.map?.image).toBe(bitmap);
    expect(material.map?.colorSpace).toBe(SRGBColorSpace);
    expect(material.map?.flipY).toBe(false); // a glTF's v runs down the picture
    expect(scene.children.filter((child) => 'isLight' in child)).toHaveLength(0);
  });

  it('mask-generation R4 the background is the caller\'s mid grey 0x808080, not the grey render\'s dark one', () => {
    const spy = createSpyRenderer();
    renderGreySnapshots(spy.renderer, new BufferGeometry(), [createCameraRecord('c0')], [placement(0)], 8, {}, { style: { kind: 'albedo', image: bitmap }, background: MASK_ATLAS_BACKGROUND });
    expect(MASK_ATLAS_BACKGROUND).toBe(0x808080);
    expect(spy.clears).toEqual([0x808080]);
  });

  it('mask-generation R4 without the albedo option the grey render and its background are as before', () => {
    const spy = createSpyRenderer();
    renderGreySnapshots(spy.renderer, new BufferGeometry(), [createCameraRecord('c0')], [placement(0)], 8);
    expect(spy.clears).toEqual([0x303030]);
    const mesh = spy.scenes[0]!.children.find((child): child is Mesh => child instanceof Mesh)!;
    expect(mesh.material).not.toBeInstanceOf(MeshBasicMaterial);
  });
});

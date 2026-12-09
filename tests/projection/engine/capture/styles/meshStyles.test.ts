import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial, SRGBColorSpace, DirectionalLight, type Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createAlbedoStyle, createDepthStyle, createGreyStyle } from '../../../../../src/projection/engine/capture/styles/meshStyles';
import { createCameraRecord } from '../../../../support/fakeRenderer';

const triangle = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
const meshOf = (children: readonly unknown[]) => children.find((child): child is Mesh => child instanceof Mesh)!;
const lightsIn = (children: readonly object[]) => children.filter((child) => 'isLight' in child);

describe('meshStyles', () => {
  it('engine R10 the grey style draws a lit grey surface and moves the light to each tile camera', () => {
    const style = createGreyStyle(triangle);
    expect(style.surface).toBeInstanceOf(MeshLambertMaterial);
    expect(style.surface.polygonOffset).toBe(false);
    expect(meshOf(style.scene.children).material).toBe(style.surface);
    expect(lightsIn(style.scene.children)).toHaveLength(2);
    style.prepareTile!({ ...createCameraRecord('core-0'), position: [3, 0, 0], target: [0, 1, 0] });
    const light = style.scene.children.find((child): child is DirectionalLight => child instanceof DirectionalLight)!;
    expect(light.position.toArray()).toEqual([3, 0, 0]);
    expect(light.target.position.toArray()).toEqual([0, 1, 0]);
    const freed = vi.fn();
    style.surface.addEventListener('dispose', freed);
    style.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it('engine R10 the depth style scales its ramp to the model in each tile', () => {
    const style = createDepthStyle(triangle);
    const material = style.surface as ShaderMaterial;
    expect(material).toBeInstanceOf(ShaderMaterial);
    style.prepareTile!(createCameraRecord('core-0')); // the camera is 3 units in front of a flat triangle
    expect(material.uniforms['uNear']!.value).toBeCloseTo(3);
    expect(material.uniforms['uFar']!.value).toBeCloseTo(3);
    const freed = vi.fn();
    material.addEventListener('dispose', freed);
    style.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it('mask-generation R4 the albedo style is unlit, and disposing it frees the texture but never closes the image', () => {
    vi.stubGlobal('ImageBitmap', class {});
    const close = vi.fn();
    const image = { width: 4, height: 4, close } as unknown as ImageBitmap;
    const style = createAlbedoStyle(triangle, image);
    const map = (style.surface as MeshBasicMaterial).map as Texture;
    expect(style.surface).toBeInstanceOf(MeshBasicMaterial);
    expect([map.image, map.colorSpace, map.flipY]).toEqual([image, SRGBColorSpace, false]);
    expect(lightsIn(style.scene.children)).toHaveLength(0);
    const freed = vi.fn();
    map.addEventListener('dispose', freed);
    style.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

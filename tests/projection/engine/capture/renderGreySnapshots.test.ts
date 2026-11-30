import { BufferGeometry, OrthographicCamera, type Camera, type Scene } from 'three';
import { describe, expect, it } from 'vitest';
import type { TilePlacement } from '../../../../src/projection/engine/capture/layout/layoutTypes';
import { renderGreySnapshots } from '../../../../src/projection/engine/capture/renderGreySnapshots';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const placement = (cameraIndex: number, window: TilePlacement['window']): TilePlacement => ({ cameraIndex, content: { x: 0, y: 0, w: 8, h: 8 }, cropRect: window, trimRect: window, window, squarePx: 8 });

describe('renderGreySnapshots', () => {
  it('view-projection R1 draws each tile with the record camera of its placement, cut to the placement window', () => {
    const { renderer } = createFakeRenderer();
    const cameras: Camera[] = [];
    renderer.render = ((_scene: Scene, camera: Camera) => void cameras.push(camera)) as typeof renderer.render;
    const front = createCameraRecord('core-0');
    const side = { ...createCameraRecord('core-1'), position: [3, 0, 0] as [number, number, number] };
    const result = renderGreySnapshots(renderer, new BufferGeometry(), [front, side], [placement(1, { x: 0, y: 0, w: 0.5, h: 0.25 })], 8);
    expect(result.ok).toBe(true);
    expect(cameras).toHaveLength(1);
    const camera = cameras[0] as OrthographicCamera;
    expect(camera).toBeInstanceOf(OrthographicCamera);
    expect(camera.position.toArray()).toEqual([3, 0, 0]);
    expect([camera.left, camera.right, camera.top, camera.bottom, camera.near, camera.far]).toEqual([-1, 0, 1, 0.5, 1, 5]);
  });
});

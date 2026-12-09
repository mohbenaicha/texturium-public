import { BufferGeometry, Float32BufferAttribute, OrthographicCamera, Scene, type Camera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TilePlacement } from '../../../../src/projection/engine/capture/layout/layoutTypes';
import { renderGreySnapshots } from '../../../../src/projection/engine/capture/renderGreySnapshots';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const placement = (cameraIndex: number, window: TilePlacement['window']): TilePlacement => ({ cameraIndex, content: { x: 0, y: 0, w: 8, h: 8 }, cropRect: window, trimRect: window, window, squarePx: 8 });

function countRenders(options: Parameters<typeof renderGreySnapshots>[6]): number {
  const { renderer } = createFakeRenderer();
  let renders = 0;
  renderer.render = (() => void (renders += 1)) as typeof renderer.render;
  const triangle = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const result = renderGreySnapshots(renderer, triangle, [createCameraRecord('core-0')], [placement(0, { x: 0, y: 0, w: 1, h: 1 })], 8, {}, options);
  expect(result.ok).toBe(true);
  return renders;
}

describe('renderGreySnapshots', () => {
  it('engine R10 outlines add a normal, a depth and a sharp edge pass per tile, and only to the grey render', () => {
    expect(countRenders({})).toBe(1);
    expect(countRenders({ style: { kind: 'outlines' } })).toBe(4);
    expect(countRenders({ style: { kind: 'depth' } })).toBe(1);
    expect(countRenders({ style: { kind: 'look', look: { scene: new Scene(), enter: () => () => undefined } } })).toBe(1);
  });

  it('engine R10 a cancelled render still leaves the look, and paints nothing over', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const leave = vi.fn();
    const signal = AbortSignal.abort();
    const look = { scene: new Scene(), enter: () => leave };
    const aborted = renderGreySnapshots(renderer, new BufferGeometry(), [createCameraRecord('core-0')], [placement(0, { x: 0, y: 0, w: 1, h: 1 })], 8, { signal }, { style: { kind: 'look', look } });
    expect(aborted.ok).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
    const outlined = renderGreySnapshots(renderer, new BufferGeometry(), [createCameraRecord('core-0')], [placement(0, { x: 0, y: 0, w: 1, h: 1 })], 8, { signal }, { style: { kind: 'outlines' } });
    expect(outlined.ok).toBe(false);
    expect(renderCalls()).toBe(0);
  });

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

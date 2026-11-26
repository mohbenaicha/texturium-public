import { BufferGeometry, Color, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { renderGreySnapshots } from '../../../../src/projection/engine/capture/renderGreySnapshots';
import type { TilePlacement } from '../../../../src/projection/engine/capture/layout/layoutTypes';
import { createCameraRecord } from '../../../support/fakeRenderer';

// A renderer that draws nothing: the read-back stays transparent, so the whole tile is background.
function createBlankRenderer() {
  const clears: Array<{ color: number; alpha: number }> = [];
  let current = { color: 0, alpha: 0 };
  const renderer = {
    autoClear: true,
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => null,
    getClearColor: (target: Color) => target.set(0),
    getClearAlpha: () => 0,
    setRenderTarget: () => undefined,
    setClearColor: (color: number, alpha: number) => void (current = { color, alpha }),
    clear: () => void clears.push(current),
    readRenderTargetPixels: () => undefined,
    render: () => undefined,
  } as unknown as WebGLRenderer;
  return { renderer, clears };
}

const placement: TilePlacement = { cameraIndex: 0, content: { x: 0, y: 0, w: 40, h: 40 }, cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, window: { x: 0, y: 0, w: 1, h: 1 }, squarePx: 40 };

describe('renderGreySnapshots with view marks (snapshot-orientation)', () => {
  it('R2 clears transparent black, then returns opaque pixels with the strips painted', () => {
    const spy = createBlankRenderer();
    const result = renderGreySnapshots(spy.renderer, new BufferGeometry(), [createCameraRecord('core-0')], [placement], 40, {}, { viewMarks: true });
    expect(spy.clears[0]).toEqual({ color: 0, alpha: 0 });
    if (!result.ok) throw new Error(result.error.message);
    expect([...result.value.subarray(10 * 4, 11 * 4)]).toEqual([30, 100, 255, 255]); // top edge, front view: the top colour
    const middle = (20 * 40 + 20) * 4;
    expect([...result.value.subarray(middle, middle + 4)]).toEqual([48, 48, 48, 255]);
  });

  it('R6 without the option nothing changes: cleared to the background, no marks', () => {
    const spy = createBlankRenderer();
    const result = renderGreySnapshots(spy.renderer, new BufferGeometry(), [createCameraRecord('core-0')], [placement], 40);
    expect(spy.clears[0]).toEqual({ color: 0x303030, alpha: 1 });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.every((value) => value === 0)).toBe(true);
  });
});

import { BufferGeometry, Float32BufferAttribute, type WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { drawOutlines } from '../../../../../src/projection/engine/capture/outlines/drawOutlines';
import type { TilePlacement } from '../../../../../src/projection/engine/capture/layout/layoutTypes';
import { createCameraRecord, createFakeRenderer } from '../../../../support/fakeRenderer';

const window = { x: 0, y: 0, w: 1, h: 1 };
const placement: TilePlacement = { cameraIndex: 0, content: { x: 2, y: 1, w: 4, h: 4 }, cropRect: window, trimRect: window, window, squarePx: 4 };

describe('drawOutlines', () => {
  it('engine R10 outlines paint the covered pixels inside the tile only, and keep their alpha', () => {
    const { renderer } = createFakeRenderer();
    // The normal and depth passes read back a model covering the left half of the tile, facing the camera at one depth; the third pass shows no sharp edge.
    let reads = 0;
    renderer.readRenderTargetPixels = ((_target: WebGLRenderTarget, _x: number, _y: number, width: number, height: number, bytes: Uint8Array) => {
      reads += 1;
      if (reads === 3) return;
      for (let y = 0; y < height; y += 1) for (let x = 0; x < width / 2; x += 1) bytes.set([128, 128, 255, 255], (y * width + x) * 4);
    }) as typeof renderer.readRenderTargetPixels;
    const pixels = new Uint8ClampedArray(8 * 8 * 4).fill(200);
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    drawOutlines(renderer, { geometry, cameras: [createCameraRecord('core-0')], placements: [placement], pixels, canvasWidth: 8, canvasHeight: 8, longestSide: 1 });
    const at = (x: number, y: number) => [...pixels.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 4)];
    expect(at(3, 2)).toEqual([0, 0, 0, 200]); // the model pixel beside the empty half
    expect(at(2, 2)).toEqual([200, 200, 200, 200]); // inside the model, at the tile's edge
    expect(at(4, 2)).toEqual([200, 200, 200, 200]); // background
    expect(at(1, 2)).toEqual([200, 200, 200, 200]); // outside the tile
  });
});

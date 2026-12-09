import { BufferGeometry, Float32BufferAttribute, LineSegments } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { withOutlines, withWireframe } from '../../../../../src/projection/engine/capture/styles/lineStyles';
import { createGreyStyle } from '../../../../../src/projection/engine/capture/styles/meshStyles';
import { createCameraRecord, createFakeRenderer } from '../../../../support/fakeRenderer';

const triangle = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
const full = { x: 0, y: 0, w: 1, h: 1 };

describe('lineStyles', () => {
  it('engine R10 the wireframe adds the triangle edges and pushes the surface back, and disposes both', () => {
    const base = createGreyStyle(triangle);
    const disposeBase = vi.spyOn(base, 'dispose');
    const style = withWireframe(base, triangle);
    const lines = style.scene.children.find((child): child is LineSegments => child instanceof LineSegments)!;
    expect(lines.geometry.getAttribute('position').count).toBe(6); // three edges
    expect(base.surface.polygonOffset).toBe(true);
    expect(style.prepareTile).toBe(base.prepareTile);
    const freed = vi.fn();
    lines.geometry.addEventListener('dispose', freed);
    style.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(disposeBase).toHaveBeenCalledTimes(1);
  });

  it('engine R10 outlines keep the base scene and paint over the finished pixels with three passes per tile', () => {
    const base = createGreyStyle(triangle);
    const style = withOutlines(base, triangle);
    expect(style.scene).toBe(base.scene);
    const { renderer, renderCalls } = createFakeRenderer();
    const placements = [{ cameraIndex: 0, content: { x: 0, y: 0, w: 4, h: 4 }, cropRect: full, trimRect: full, window: full, squarePx: 4 }];
    style.paintOver!(renderer, { cameras: [createCameraRecord('core-0')], placements, pixels: new Uint8ClampedArray(64), width: 4, height: 4 });
    expect(renderCalls()).toBe(3);
  });
});

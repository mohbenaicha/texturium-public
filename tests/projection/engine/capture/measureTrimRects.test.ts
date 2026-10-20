import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { measureTrimRects } from '../../../../src/projection/engine/capture/measureTrimRects';
import { ID_RENDER_SIZE_PX } from '../../../../src/projection/engine/rig/rigTypes';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const SIZE = ID_RENDER_SIZE_PX;

function triangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  return geometry;
}

// Writes alpha 255 in the block [x0, x1] x [y0, y1] of the bottom-up read-back (y counts from the bottom).
const fillBlock = (x0: number, y0: number, x1: number, y1: number) => (buffer: ArrayBufferView) => {
  const pixels = buffer as Uint8Array;
  pixels.fill(0);
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) pixels[(y * SIZE + x) * 4 + 3] = 255;
};

describe('measureTrimRects', () => {
  it('TestR4_the_silhouette_is_returned_as_fractions_of_the_square_with_the_origin_at_the_top_left', () => {
    const { renderer } = createFakeRenderer({ fillPixels: fillBlock(384, 0, 1151, 767) });
    const result = measureTrimRects(renderer, triangle(), [createCameraRecord('core-0')]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [rect] = result.value;
    expect(rect!.x).toBeCloseTo(384 / SIZE, 9);
    expect(rect!.w).toBeCloseTo(768 / SIZE, 9);
    expect(rect!.h).toBeCloseTo(768 / SIZE, 9);
    // The block sits on the bottom rows of the read-back, which is the bottom of the image.
    expect(rect!.y).toBeCloseTo((SIZE - 768) / SIZE, 9);
  });

  it('TestR4_one_rectangle_per_camera_in_camera_order', () => {
    const { renderer, renderCalls } = createFakeRenderer({ fillPixels: fillBlock(0, 0, SIZE - 1, SIZE - 1) });
    const result = measureTrimRects(renderer, triangle(), [createCameraRecord('core-0'), createCameraRecord('core-1'), createCameraRecord('aux-0', 'aux')]);
    expect(result.ok && result.value).toEqual([0, 1, 2].map(() => ({ x: 0, y: 0, w: 1, h: 1 })));
    expect(renderCalls()).toBe(3);
  });

  it('TestR4_an_empty_silhouette_is_refused_naming_the_view', () => {
    const { renderer } = createFakeRenderer({ fillPixels: (buffer) => (buffer as Uint8Array).fill(0) });
    const result = measureTrimRects(renderer, triangle(), [createCameraRecord('core-0')]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('model-invalid');
      expect(result.error.message).toContain('core-0');
    }
  });

  it('TestR4_a_lost_context_is_reported_before_any_render', () => {
    const { renderer, renderCalls } = createFakeRenderer({ contextLost: true });
    const result = measureTrimRects(renderer, triangle(), [createCameraRecord('core-0')]);
    expect(!result.ok && result.error.code).toBe('context-lost');
    expect(renderCalls()).toBe(0);
  });

  it('TestR15_a_cancelled_call_returns_aborted_without_rendering', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const controller = new AbortController();
    controller.abort();
    const result = measureTrimRects(renderer, triangle(), [createCameraRecord('core-0')], { signal: controller.signal });
    expect(!result.ok && result.error.code).toBe('aborted');
    expect(renderCalls()).toBe(0);
  });
});

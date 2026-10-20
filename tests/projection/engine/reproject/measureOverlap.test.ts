import { BufferAttribute, BufferGeometry, DataArrayTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { OVERLAP_SIZE_PX, measureOverlap } from '../../../../src/projection/engine/reproject/measureOverlap';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  result.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  result.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return result;
}

function fakeCore(): CoreResources {
  return {
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx: 8,
    colorSizePx: 8,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
}

// Two passes are read back: the first holds layers 0-3 in R, G, B, A and the second layers 4-5 in R, G. A byte is the layer's
// G times 255 where the layer sees the texel, 0 where it does not.
function fillTwoPasses(first: Record<number, number[]>, second: Record<number, number[]>): (buffer: ArrayBufferView) => void {
  let call = 0;
  return (buffer) => {
    const bytes = buffer as Uint8Array;
    const texels = call === 0 ? first : second;
    call += 1;
    bytes.fill(0); // a real readback overwrites the whole buffer
    for (const [texel, values] of Object.entries(texels)) bytes.set(values, Number(texel) * 4);
  };
}

describe('measureOverlap', () => {
  it('R43 counts shared texels and the mean G of each layer over them, from both passes', () => {
    const { renderer } = createFakeRenderer({
      fillPixels: fillTwoPasses(
        { 0: [255, 128, 0, 0], 1: [102, 255, 0, 0], 2: [255, 0, 0, 0], 3: [255, 0, 0, 0] },
        { 3: [255, 51, 0, 0] },
      ),
    });
    const result = measureOverlap(renderer, geometry(), fakeCore(), new AllocationLedger());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { area, meanG } = result.value;
    expect(area[0]![1]).toBe(2);
    expect(area[1]![0]).toBe(2);
    expect(meanG[0]![1]).toBeCloseTo((255 + 102) / 2 / 255, 12);
    expect(meanG[1]![0]).toBeCloseTo((128 + 255) / 2 / 255, 12);
    expect(area[0]![4]).toBe(1);
    expect(meanG[4]![0]).toBeCloseTo(1, 12);
    expect(area[0]![5]).toBe(1);
    expect(meanG[5]![0]).toBeCloseTo(51 / 255, 12);
    expect(area[4]![5]).toBe(1);
    expect(area[1]![4]).toBe(0); // layer 1 and 4 never share a texel
    expect(meanG[1]![4]).toBe(0);
    expect(area[0]![0]).toBe(4); // the diagonal is the number of texels the layer sees
    expect(meanG[0]![0]).toBeCloseTo((255 + 102 + 255 + 255) / 4 / 255, 12);
  });

  it('R43 the table is symmetric in area and empty when no texel is seen', () => {
    const result = measureOverlap(createFakeRenderer().renderer, geometry(), fakeCore(), new AllocationLedger());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 6; j += 1) {
        expect(result.value.area[i]![j]).toBe(0);
        expect(result.value.meanG[i]![j]).toBe(0);
      }
    }
  });

  it('R43 uses one transient target of the fixed size and frees it', () => {
    const ledger = new AllocationLedger();
    measureOverlap(createFakeRenderer().renderer, geometry(), fakeCore(), ledger);
    expect(ledger.entries()).toHaveLength(0);
    expect(ledger.peakBytes).toBe(OVERLAP_SIZE_PX * OVERLAP_SIZE_PX * 4);
    expect(OVERLAP_SIZE_PX).toBe(1024);
  });

  it('R43 a render failure returns an error and leaves the ledger empty', () => {
    const ledger = new AllocationLedger();
    const result = measureOverlap(createFakeRenderer({ throwOnRender: 2 }).renderer, geometry(), fakeCore(), ledger);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R43 a lost context or a cancelled call returns its error before rendering', () => {
    const lost = createFakeRenderer({ contextLost: true });
    const lostResult = measureOverlap(lost.renderer, geometry(), fakeCore(), new AllocationLedger());
    expect(!lostResult.ok && lostResult.error.code).toBe('context-lost');
    expect(lost.renderCalls()).toBe(0);

    const controller = new AbortController();
    controller.abort();
    const cancelled = createFakeRenderer();
    const cancelledResult = measureOverlap(cancelled.renderer, geometry(), fakeCore(), new AllocationLedger(), { signal: controller.signal });
    expect(!cancelledResult.ok && cancelledResult.error.code).toBe('aborted');
    expect(cancelled.renderCalls()).toBe(0);
  });
});

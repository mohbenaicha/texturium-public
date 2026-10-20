import { BufferAttribute, BufferGeometry, DataArrayTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { buildDebugProjection } from '../../../../src/projection/engine/reproject/debugProjection';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const MAP_SIZE = 8;
const SIZE = 16;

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
    mapSizePx: MAP_SIZE,
    colorSizePx: MAP_SIZE,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
}

const auxCameras = (count: number) => Array.from({ length: count }, (_, i) => createCameraRecord(`aux-${i}`, 'aux'));

describe('buildDebugProjection', () => {
  it('R32 keeps exactly one 8-bit coverage texture resident and dispose frees it', () => {
    const { renderer } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = buildDebugProjection(renderer, geometry(), fakeCore(), auxCameras(2), SIZE, ledger);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(ledger.entries().map((entry) => [entry.name, entry.bytes])).toEqual([['debug coverage', SIZE * SIZE]]);
    result.value.dispose();
    result.value.dispose(); // idempotent
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R32 handles one aux camera at a time: the peak does not grow with the number of aux cameras', () => {
    const peakWith = (count: number): number => {
      const ledger = new AllocationLedger();
      const result = buildDebugProjection(createFakeRenderer().renderer, geometry(), fakeCore(), auxCameras(count), SIZE, ledger);
      if (result.ok) result.value.dispose();
      return ledger.peakBytes;
    };
    expect(peakWith(1)).toBeGreaterThan(SIZE * SIZE); // a depth map is built on top of the coverage texture
    expect(peakWith(5)).toBe(peakWith(1));
  });

  it('R32 with no aux cameras it still renders the six core layers into the coverage texture', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const result = buildDebugProjection(renderer, geometry(), fakeCore(), [], SIZE, new AllocationLedger());
    expect(result.ok).toBe(true);
    expect(renderCalls()).toBe(1);
  });

  it('R36 a render failure while building returns an error and leaves the ledger empty', () => {
    // Render calls: 1 core pass, 2 depth of aux camera 0 (throws).
    const { renderer } = createFakeRenderer({ throwOnRender: 2 });
    const ledger = new AllocationLedger();
    const result = buildDebugProjection(renderer, geometry(), fakeCore(), auxCameras(1), SIZE, ledger);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R32 a lost context or a cancelled call returns its error without allocating', () => {
    const lost = createFakeRenderer({ contextLost: true });
    const lostResult = buildDebugProjection(lost.renderer, geometry(), fakeCore(), [], SIZE, new AllocationLedger());
    expect(!lostResult.ok && lostResult.error.code).toBe('context-lost');

    const controller = new AbortController();
    controller.abort();
    const ledger = new AllocationLedger();
    const aborted = buildDebugProjection(createFakeRenderer().renderer, geometry(), fakeCore(), auxCameras(1), SIZE, ledger, { signal: controller.signal });
    expect(!aborted.ok && aborted.error.code).toBe('aborted');
    expect(ledger.entries()).toHaveLength(0);
  });
});

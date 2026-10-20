import { BufferAttribute, BufferGeometry, DataArrayTexture } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { computeCoverageMask } from '../../../../src/projection/engine/reproject/coverageMask';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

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
    mapSizePx: 8,
    colorSizePx: 8,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
}

let imageData: { data: Uint8ClampedArray; width: number; height: number } | undefined;

beforeEach(() => {
  imageData = undefined;
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn((source: { data: Uint8ClampedArray; width: number; height: number }) => {
      imageData = source;
      return Promise.resolve({ width: source.width, height: source.height, close: vi.fn() });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('computeCoverageMask', () => {
  it('R33 returns an opaque white-or-black bitmap of the requested size and leaves no allocation behind', async () => {
    const { renderer } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = await computeCoverageMask(renderer, geometry(), fakeCore(), [createCameraRecord('aux-0', 'aux')], SIZE, ledger);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([result.value.width, result.value.height]).toEqual([SIZE, SIZE]);
    expect(ledger.entries()).toHaveLength(0);
    for (let t = 0; t < SIZE * SIZE; t += 1) {
      expect(imageData!.data[t * 4 + 3]).toBe(255);
      expect([0, 255]).toContain(imageData!.data[t * 4]);
    }
  });

  it('R33 row 0 of the bitmap is the top of the UV square (v = 1): a covered texel at v = 0 lands in the last row', async () => {
    const { renderer } = createFakeRenderer({
      fillPixels: (buffer) => {
        (buffer as Uint8Array)[0] = 255; // GL readback texel (0, 0): u = 0, v = 0
      },
    });
    await computeCoverageMask(renderer, geometry(), fakeCore(), [], SIZE, new AllocationLedger());
    const at = (x: number, y: number): number => imageData!.data[(y * SIZE + x) * 4]!;
    expect(at(0, SIZE - 1)).toBe(255);
    expect(at(0, 0)).toBe(0);
    expect(at(1, SIZE - 1)).toBe(0);
  });

  it('R33 a render failure returns an error and leaves the ledger empty', async () => {
    const { renderer } = createFakeRenderer({ throwOnRender: 2 });
    const ledger = new AllocationLedger();
    const result = await computeCoverageMask(renderer, geometry(), fakeCore(), [createCameraRecord('aux-0', 'aux')], SIZE, ledger);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R33 a lost context or a cancelled call returns its error', async () => {
    const lost = await computeCoverageMask(createFakeRenderer({ contextLost: true }).renderer, geometry(), fakeCore(), [], SIZE, new AllocationLedger());
    expect(!lost.ok && lost.error.code).toBe('context-lost');
    const controller = new AbortController();
    controller.abort();
    const aborted = await computeCoverageMask(createFakeRenderer().renderer, geometry(), fakeCore(), [], SIZE, new AllocationLedger(), { signal: controller.signal });
    expect(!aborted.ok && aborted.error.code).toBe('aborted');
  });
});

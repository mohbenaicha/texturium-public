import { BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, FloatType, RGBAFormat } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { bakeTexture } from '../../../../src/projection/engine/reproject/bakeTexture';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const SIZE = 1024;
const NEUTRAL = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  result.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  result.setAttribute('uv', new BufferAttribute(new Float32Array([0.1, 0.1, 0.9, 0.1, 0.1, 0.9]), 2));
  result.setIndex([0, 1, 2]);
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

const auxBase = (): DataTexture => new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType);

describe('bakeTexture', () => {
  it('R30 returns an RGBA image of the chosen size and frees every transient allocation', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, ledger);
    expect(result.ok).toBe(true);
    expect(renderCalls()).toBe(2); // one blend pass (colour and "reached" together) and one dilation pass
    if (!result.ok) return;
    expect(result.value.sizePx).toBe(SIZE);
    expect(result.value.pixels).toHaveLength(SIZE * SIZE * 4);
    expect(result.value.fillStats.unfilledPct).toBeGreaterThanOrEqual(0);
    expect(ledger.entries()).toHaveLength(0);
    expect(ledger.peakBytes).toBe(SIZE * SIZE * 4 * 2); // the dilation pair (source and target) is the largest moment
  });

  it('R30 the blend pass marks reached texels with alpha 255 and unreached mesh texels with a lower alpha; the shares come from that', () => {
    // First readback is the blend pass: texel 0 reached (alpha 255), texel 1 on the mesh but not reached (alpha 153).
    let call = 0;
    const { renderer } = createFakeRenderer({
      fillPixels: (buffer) => {
        const bytes = buffer as Uint8Array;
        if (call === 0) {
          bytes.set([10, 20, 30, 255], 0);
          bytes.set([0, 0, 0, 153], 4);
        }
        call += 1;
      },
    });
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger(), {}, undefined, undefined, { fill: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.fillStats.meshTexels).toBe(2);
    expect(result.value.fillStats.coveredPct).toBe(50);
    expect(result.value.fillStats.unfilledPct).toBe(0);
  });

  it('engine R56 with fill off the unreached mesh texel keeps opaque black and is not touched; the reached one is touched', () => {
    let call = 0;
    const { renderer } = createFakeRenderer({
      fillPixels: (buffer) => {
        const bytes = buffer as Uint8Array;
        if (call === 0) {
          bytes.set([10, 20, 30, 255], 0);
          bytes.set([9, 9, 9, 153], 4);
        }
        call += 1;
      },
    });
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.value.touched.slice(0, 2)]).toEqual([1, 0]);
    expect(result.value.fillStats.filledPct).toBe(0);
    expect(result.value.fillStats.unfilledPct).toBe(50);
  });

  it('engine R56 a start image reaches the texels the bake did not write (the gutter the dilation misses keeps it)', () => {
    let call = 0;
    const { renderer } = createFakeRenderer({
      fillPixels: (buffer) => {
        const bytes = buffer as Uint8Array;
        if (call === 0) {
          bytes.set([10, 20, 30, 255], 0);
          bytes.set([9, 9, 9, 153], 4);
        }
        call += 1;
      },
    });
    const start = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let t = 0; t < SIZE * SIZE; t += 1) start.set([200, 100, 50, 255], t * 4);
    const hidden = new Uint8Array(SIZE * SIZE);
    hidden[2] = 1;
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger(), {}, undefined, undefined, { start, hiddenTexels: hidden });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.value.touched.slice(0, 3)]).toEqual([1, 0, 0]);
    expect([...result.value.pixels.slice(8, 12)]).toEqual([200, 100, 50, 255]); // the fake dilation writes nothing, so the gutter falls back to the start (the GPU spec checks the real bytes)
  });

  it('engine R56 a start or a hidden mask that is not the bake size squared is refused', () => {
    const { renderer } = createFakeRenderer();
    const bad = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger(), {}, undefined, undefined, { start: new Uint8ClampedArray(16) });
    expect(!bad.ok && bad.error.code).toBe('internal');
    const badHidden = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger(), {}, undefined, undefined, { hiddenTexels: new Uint8Array(3) });
    expect(!badHidden.ok && badHidden.error.code).toBe('internal');
  });

  it.each([512, 1023, 4097, 2048.5])('R30 refuses the output size %s without allocating or rendering', (sizePx) => {
    const { renderer, renderCalls } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, sizePx, ledger);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('atlas-size-unsupported');
    expect(renderCalls()).toBe(0);
    expect(ledger.peakBytes).toBe(0);
  });

  it('R30 accepts both ends of the 1K to 4K range', () => {
    const { renderer } = createFakeRenderer();
    for (const sizePx of [1024, 4096]) {
      const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, sizePx, new AllocationLedger());
      expect(result.ok).toBe(true);
    }
  });

  it('R36 a render failure returns an error and leaves the ledger empty', () => {
    // Render calls: 1 blend pass (throws).
    const { renderer } = createFakeRenderer({ throwOnRender: 1 });
    const ledger = new AllocationLedger();
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, ledger);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R36 a failure in the dilation pass also leaves the ledger empty', () => {
    const { renderer } = createFakeRenderer({ throwOnRender: 2 });
    const ledger = new AllocationLedger();
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, ledger);
    expect(result.ok).toBe(false);
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R30 a lost context returns context-lost before rendering anything', () => {
    const { renderer, renderCalls } = createFakeRenderer({ contextLost: true });
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('context-lost');
    expect(renderCalls()).toBe(0);
  });

  it('R30 a cancelled bake returns aborted before rendering anything', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const controller = new AbortController();
    controller.abort();
    const result = bakeTexture(renderer, geometry(), fakeCore(), auxBase(), NEUTRAL, SIZE, new AllocationLedger(), { signal: controller.signal });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('aborted');
    expect(renderCalls()).toBe(0);
  });
});

import { BufferAttribute, BufferGeometry, DataArrayTexture, WebGLRenderTarget } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromSetImages } from '../../../../src/projection/engine/reproject/imageSource';
import { accumulateAuxBase } from '../../../../src/projection/engine/reproject/accumulateAuxBase';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';
import { sourceOfBitmap, sourceOfFile } from '../../../support/imageSourceFixture';

const MAP_SIZE = 8;
const ATLAS = [createAtlasRecord([32, 32, 32, 32, 32, 32, 32], 64)];
const BASE_SIZE = 16;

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

function auxCamera(index: number): CameraRecord {
  return { ...createCameraRecord(`camera-${CORE_COUNT + index}`, 'aux'), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: 0 };
}

const CORE_COUNT = 6;
const blob = sourceOfFile(new Blob(['image']), { width: 64, height: 64 });
const drawImage = vi.fn();

beforeEach(() => {
  drawImage.mockClear();
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 64, height: 64, close: vi.fn() })));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          fillRect: () => undefined,
          drawImage,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        };
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('accumulateAuxBase', () => {
  it('R16 with no aux views it still returns one aux base and tracks exactly that', async () => {
    const { renderer } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [], ATLAS, blob, ledger, { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(ledger.entries().map((entry) => [entry.name, entry.bytes])).toEqual([['aux base', BASE_SIZE * BASE_SIZE * 8]]);
    if (result.ok) result.value.dispose();
    expect(ledger.entries()).toHaveLength(0);
  });

  it('R16 given an already decoded bitmap it does not decode the image again and leaves the bitmap open for its owner', async () => {
    const close = vi.fn();
    const bitmap = { width: 64, height: 64, close } as unknown as ImageBitmap;
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [auxCamera(0)], ATLAS, sourceOfBitmap(bitmap), new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    if (result.ok) result.value.dispose();
  });

  it('R16 given an image file it decodes it once and closes the bitmap', async () => {
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [auxCamera(0)], ATLAS, blob, new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    if (result.ok) result.value.dispose();
  });

  it('R49 a trimmed aux tile is padded back to its trim offset in the camera square, so it matches the untrimmed tile', async () => {
    const trimmed: CameraRecord = { ...auxCamera(0), cropRect: { x: 0.1, y: 0.2, w: 0.25, h: 0.25 }, trimRect: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } };
    const bitmap = { width: 64, height: 64, close: vi.fn() } as unknown as ImageBitmap;
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [trimmed], ATLAS, sourceOfBitmap(bitmap), new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    // Square 32 on a 64 atlas read from a 64 image: tile side 32, trim at (8, 8) of size 16.
    expect(drawImage.mock.calls[0]!.slice(1)).toEqual([6.4, 12.8, 16, 16, 8, 8, 16, 16]);
    if (result.ok) result.value.dispose();
  });

  it('R49 a returned image of another size scales the aux tile side and its trim offset together', async () => {
    const trimmed: CameraRecord = { ...auxCamera(0), cropRect: { x: 0.1, y: 0.2, w: 0.25, h: 0.25 }, trimRect: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } };
    const bitmap = { width: 128, height: 128, close: vi.fn() } as unknown as ImageBitmap;
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [trimmed], ATLAS, sourceOfBitmap(bitmap), new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(drawImage.mock.calls[0]!.slice(5)).toEqual([16, 16, 32, 32]);
    if (result.ok) result.value.dispose();
  });

  it('R16 a cancelled call with no aux views returns aborted, allocates nothing and does not decode the image', async () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const controller = new AbortController();
    controller.abort();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [], ATLAS, blob, ledger, { sizePx: BASE_SIZE }, { signal: controller.signal });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('aborted');
    expect(ledger.entries()).toHaveLength(0);
    expect(renderCalls()).toBe(0);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it('R16 a render failure inside a view returns an error, frees every target and leaves the ledger empty', async () => {
    const disposeTarget = vi.spyOn(WebGLRenderTarget.prototype, 'dispose');
    // Render calls: 1 core coverage, 2 aux depth, 3 aux usable flags (throws).
    const { renderer } = createFakeRenderer({ throwOnRender: 3 });
    const ledger = new AllocationLedger();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [auxCamera(0)], ATLAS, blob, ledger, { sizePx: BASE_SIZE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(ledger.entries()).toHaveLength(0);
    expect(disposeTarget.mock.calls.length).toBeGreaterThanOrEqual(3); // aux base, flags and the depth target
  });

  it('custom R23 with no aux views no image is opened', async () => {
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [], ATLAS, blob, new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(createImageBitmap).not.toHaveBeenCalled();
    if (result.ok) result.value.dispose();
  });

  it('custom R23 aux views on an aux image read their tile side from that image\'s own atlas and size', async () => {
    // Image 0 holds the core views; image 1 (canvas 100, returned at 200) is the aux sheet: camera-6 is placed there with square 40.
    const atlases = [
      { ...createAtlasRecord([32, 32, 32, 32, 32, 32], 64) },
      { ...createAtlasRecord([40], 100), kind: 'aux' as const, cameraIds: ['camera-6'] },
    ];
    const aux: CameraRecord = { ...auxCamera(0), imageIndex: 1 };
    const opened: number[] = [];
    const source = sourceFromSetImages({
      sizes: [{ width: 64, height: 64 }, { width: 200, height: 200 }],
      open: async (index) => (opened.push(index), { ok: true, value: { width: 200, height: 200, close: vi.fn() } as unknown as ImageBitmap }),
    });
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [aux], atlases, source, new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(opened).toEqual([1]);
    expect(drawImage.mock.calls[0]!.slice(5)).toEqual([0, 0, 80, 80]); // 40 x 200 / 100
    if (result.ok) result.value.dispose();
  });

  it('custom R24 several aux views on one image open it once, and it is closed afterwards', async () => {
    const close = vi.fn();
    const open = vi.fn(async () => ({ ok: true as const, value: { width: 64, height: 64, close } as unknown as ImageBitmap }));
    const { renderer } = createFakeRenderer();
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [auxCamera(0), { ...auxCamera(0), id: 'camera-6' }], ATLAS, sourceFromSetImages({ sizes: [{ width: 64, height: 64 }], open }), new AllocationLedger(), { sizePx: BASE_SIZE });
    expect(result.ok).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    if (result.ok) result.value.dispose();
  });

  it('custom R24 an aux image that cannot be opened fails with image-unreadable and leaves the ledger empty', async () => {
    const { renderer } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const source = sourceFromSetImages({ sizes: [{ width: 64, height: 64 }], open: async () => ({ ok: false, error: { code: 'internal', message: 'gone' } }) });
    const result = await accumulateAuxBase(renderer, geometry(), fakeCore(), [auxCamera(0)], ATLAS, source, ledger, { sizePx: BASE_SIZE });
    expect(!result.ok && result.error.code).toBe('image-unreadable');
    expect(ledger.entries()).toHaveLength(0);
  });
});

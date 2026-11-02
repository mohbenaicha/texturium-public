import { BufferAttribute, BufferGeometry, DataArrayTexture, RedFormat } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { buildDepthMaps } from '../../../../src/projection/engine/reproject/buildDepthMaps';
import { buildReachMaps } from '../../../../src/projection/engine/reproject/buildReachMaps';
import { releaseDataAfterUpload } from '../../../../src/projection/engine/reproject/releaseDataAfterUpload';
import { uploadCoreAtlas } from '../../../../src/projection/engine/reproject/uploadCoreAtlas';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';
import { sourceOfBitmap, sourceOfFile } from '../../../support/imageSourceFixture';
import type { CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';

const SIZE = 8;

function triangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  return geometry;
}

// The pixels three.js keeps for a texture until it is released.
const cpuBytes = (texture: DataArrayTexture): unknown => (texture.image as { data: unknown }).data;

// three.js calls onUpdate right after it copies the texture to the GPU.
const simulateUpload = (texture: DataArrayTexture): void => texture.onUpdate();

describe('releaseDataAfterUpload', () => {
  it('R35 the CPU pixels are dropped once the texture has been uploaded, not before', () => {
    const texture = new DataArrayTexture(new Uint8Array(SIZE * SIZE * 2), SIZE, SIZE, 2);
    releaseDataAfterUpload(texture);
    expect(cpuBytes(texture)).not.toBeNull();
    simulateUpload(texture);
    expect(cpuBytes(texture)).toBeNull();
  });

  it('R35 it keeps the texture size and does nothing on a second upload callback', () => {
    const texture = new DataArrayTexture(new Uint8Array(SIZE * SIZE), SIZE, SIZE, 1);
    texture.format = RedFormat;
    releaseDataAfterUpload(texture);
    simulateUpload(texture);
    expect(() => simulateUpload(texture)).not.toThrow();
    expect([texture.image.width, texture.image.height, texture.image.depth]).toEqual([SIZE, SIZE, 1]);
  });
});

describe('CPU copies of the core resources', () => {
  it('R35 depth maps: the per-layer copies are views of the texture data, not a second copy, and the data is released after upload', () => {
    const { renderer } = createFakeRenderer();
    const result = buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0'), createCameraRecord('core-1')], SIZE, new AllocationLedger());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { texture, layers } = result.value;
    const data = cpuBytes(texture) as Float32Array;
    for (const layer of layers) expect(layer.buffer).toBe(data.buffer);
    expect(layers[1]!.byteOffset).toBe(SIZE * SIZE * 4);
    simulateUpload(texture);
    expect(cpuBytes(texture)).toBeNull();
    expect(layers[0]).toHaveLength(SIZE * SIZE); // the views the reach maps are built from stay usable
  });

  it('R35 reach maps: the data is released after upload', () => {
    const depth = [new Float32Array(SIZE * SIZE).fill(1)];
    const texture = buildReachMaps(depth, SIZE, new AllocationLedger());
    expect(cpuBytes(texture)).not.toBeNull();
    simulateUpload(texture);
    expect(cpuBytes(texture)).toBeNull();
  });
});

describe('uploadCoreAtlas', () => {
  const cameras = Array.from({ length: 6 }, (_, i) => ({ ...createCameraRecord(`camera-${i}`), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, imageIndex: 0 })) as CameraRecord[];
  const atlas = createAtlasRecord([32, 32, 32, 32, 32, 32]);
  const closeBitmap = vi.fn();

  beforeEach(() => {
    closeBitmap.mockClear();
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 64, height: 64, close: closeBitmap })));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            fillRect: () => undefined,
            drawImage: () => undefined,
            getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          };
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('R35 given an image file it decodes it once, closes the bitmap and releases the pixels after upload', async () => {
    const result = await uploadCoreAtlas(sourceOfFile(new Blob(['image'])), cameras, [atlas], new AllocationLedger());
    expect(result.ok).toBe(true);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    expect(closeBitmap).toHaveBeenCalledTimes(1);
    if (!result.ok) return;
    simulateUpload(result.value);
    expect(cpuBytes(result.value)).toBeNull();
  });

  it('R35 given an already decoded bitmap it does not decode again and leaves the bitmap open for its owner', async () => {
    const bitmap = { width: 64, height: 64, close: closeBitmap } as unknown as ImageBitmap;
    const result = await uploadCoreAtlas(sourceOfBitmap(bitmap), cameras, [atlas], new AllocationLedger());
    expect(result.ok).toBe(true);
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(closeBitmap).not.toHaveBeenCalled();
  });
});

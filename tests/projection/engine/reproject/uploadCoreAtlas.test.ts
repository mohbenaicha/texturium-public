import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger, bytesForTexture } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { uploadCoreAtlas } from '../../../../src/projection/engine/reproject/uploadCoreAtlas';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord } from '../../../support/fakeRenderer';

const drawImage = vi.fn();
const fillRect = vi.fn();
const fillStyles: unknown[] = [];
const cameras = Array.from({ length: 6 }, (_, i) => ({
  ...createCameraRecord(`core-${i}`),
  cropRect: { x: 0.1 * i, y: 0, w: 0.25, h: 0.5 },
  trimRect: { x: 0.25, y: 0.1, w: 0.5, h: 0.8 },
})) as CameraRecord[];

beforeEach(() => {
  drawImage.mockClear();
  fillRect.mockClear();
  fillStyles.length = 0;
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 100, height: 100, close: vi.fn() })));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          set fillStyle(value: unknown) {
            fillStyles.push(value);
          },
          fillRect,
          drawImage,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        };
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('uploadCoreAtlas', () => {
  it('TestR49_each_layer_is_as_large_as_the_largest_core_square_and_the_ledger_says_so', async () => {
    const ledger = new AllocationLedger();
    const result = await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048), ledger);
    expect(result.ok && [result.value.image.width, result.value.image.height, result.value.image.depth]).toEqual([400, 400, 6]);
    expect(ledger.entries().map((entry) => entry.bytes)).toEqual([bytesForTexture({ width: 400, height: 400, layers: 6, format: 'RGBA8', mips: true })]);
  });

  it('TestR49_each_tile_is_drawn_from_its_crop_rect_to_its_trim_offset_scaled_by_layer_over_square', async () => {
    await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([400, 200, 400, 200, 400, 200], 2048), new AllocationLedger());
    // Layer 1: square 200 in a 400 layer, trim {0.25, 0.1, 0.5, 0.8} -> tile (50, 20, 100, 160) on the square -> doubled.
    expect(drawImage.mock.calls[1]!.slice(5, 9)).toEqual([100, 40, 200, 320]);
    // The crop is read by fractions of the returned image: x 0.1 * 100, w 0.25 * 100.
    expect(drawImage.mock.calls[1]!.slice(1, 5)).toEqual([10, 0, 25, 50]);
  });

  it('TestR49_the_padding_around_a_tile_is_the_snapshot_background_not_transparent_black', async () => {
    await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([400, 200, 400, 200, 400, 200], 2048), new AllocationLedger());
    expect(fillStyles).toEqual(Array(6).fill('#303030'));
    expect(fillRect.mock.calls.every((call) => call[0] === 0 && call[1] === 0 && call[2] === 400 && call[3] === 400)).toBe(true);
    expect(fillRect.mock.invocationCallOrder[0]).toBeLessThan(drawImage.mock.invocationCallOrder[0]!);
  });

  it('TestR49_a_scale_that_is_not_a_whole_number_keeps_the_exact_destination', async () => {
    // Layer 1105, square 655: tile on the 655 grid is 163..492 in x (0.25 * 655 = 163.75 floors, 0.75 * 655 = 491.25 ceils).
    await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([1105, 655, 880, 655, 450, 450], 2048), new AllocationLedger());
    const [x, , w] = drawImage.mock.calls[1]!.slice(5, 8) as number[];
    expect(x).toBeCloseTo((163 * 1105) / 655, 9);
    expect(w).toBeCloseTo((329 * 1105) / 655, 9);
  });

  it('TestR49_a_returned_image_of_another_size_is_read_through_the_crop_fractions', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 400, height: 400, close: vi.fn() })));
    await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([400, 200, 400, 200, 400, 200], 2048), new AllocationLedger());
    expect(drawImage.mock.calls[1]!.slice(1, 5)).toEqual([40, 0, 100, 200]);
    expect(drawImage.mock.calls[1]!.slice(5, 9)).toEqual([100, 40, 200, 320]);
  });

  it('TestR35_there_is_no_fixed_cap_so_colour_layers_are_allocated_and_reported_whatever_the_ledger_already_holds', async () => {
    const ledger = new AllocationLedger();
    ledger.trackBytes('everything else', 400 * 1024 * 1024);
    const result = await uploadCoreAtlas(new Blob(['image']), cameras, createAtlasRecord([2048, 1000, 1400, 1000, 600, 600], 2048), ledger);
    expect(result.ok).toBe(true);
    expect(ledger.entries().map((entry) => entry.bytes)).toContain(bytesForTexture({ width: 2048, height: 2048, layers: 6, format: 'RGBA8', mips: true }));
  });
});

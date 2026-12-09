import { LinearMipmapLinearFilter, NearestFilter } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger, bytesForTexture } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromSetImages } from '../../../../src/projection/engine/reproject/imageSource';
import { uploadCoreAtlas } from '../../../../src/projection/engine/reproject/uploadCoreAtlas';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord } from '../../../support/fakeRenderer';
import { sourceOfFile } from '../../../support/imageSourceFixture';

const drawImage = vi.fn();
const fillRect = vi.fn();
const fillStyles: unknown[] = [];
const cameras = Array.from({ length: 6 }, (_, i) => ({
  ...createCameraRecord(`camera-${i}`),
  cropRect: { x: 0.1 * i, y: 0, w: 0.25, h: 0.5 },
  trimRect: { x: 0.25, y: 0.1, w: 0.5, h: 0.8 },
  imageIndex: 0,
})) as CameraRecord[];
const image = () => sourceOfFile(new Blob(['image']));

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
    const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048)], ledger);
    expect(result.ok && [result.value.image.width, result.value.image.height, result.value.image.depth]).toEqual([400, 400, 6]);
    expect(ledger.entries().map((entry) => entry.bytes)).toEqual([bytesForTexture({ width: 400, height: 400, layers: 6, format: 'RGBA8', mips: true })]);
  });

  it('TestR10_upscale_a_second_atlas_is_counted_under_its_own_name', async () => {
    const ledger = new AllocationLedger();
    await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048)], ledger, undefined, undefined, undefined, 'core atlas (transient)');
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['core atlas (transient)']);
  });

  // Restored from computeTileDestination.test.ts (computeColorSizePx, engine R49), which the multi-image change removed from src:
  // the layer side is now computed inside uploadCoreAtlas, so the same two rules are checked through its observable result.
  it('TestR49_the_colour_layer_side_is_the_largest_core_square_side', async () => {
    const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([1105, 655, 880, 655, 450, 450, 218, 218], 2048)], new AllocationLedger());
    expect(result.ok && result.value.image.width).toBe(1105);
  });

  it('TestR49_aux_squares_do_not_count', async () => {
    const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([300, 200, 100, 100, 100, 100, 900], 2048)], new AllocationLedger());
    expect(result.ok && result.value.image.width).toBe(300);
  });

  it('TestR49_each_tile_is_drawn_from_its_crop_rect_to_its_trim_offset_scaled_by_layer_over_square', async () => {
    await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 200, 400, 200, 400, 200], 2048)], new AllocationLedger());
    // Layer 1: square 200 in a 400 layer, trim {0.25, 0.1, 0.5, 0.8} -> tile (50, 20, 100, 160) on the square -> doubled.
    expect(drawImage.mock.calls[1]!.slice(5, 9)).toEqual([100, 40, 200, 320]);
    // The crop is read by fractions of the returned image: x 0.1 * 100, w 0.25 * 100.
    expect(drawImage.mock.calls[1]!.slice(1, 5)).toEqual([10, 0, 25, 50]);
  });

  it('TestR49_the_padding_around_a_tile_is_the_snapshot_background_not_transparent_black', async () => {
    await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 200, 400, 200, 400, 200], 2048)], new AllocationLedger());
    expect(fillStyles).toEqual(Array(6).fill('#303030'));
    expect(fillRect.mock.calls.every((call) => call[0] === 0 && call[1] === 0 && call[2] === 400 && call[3] === 400)).toBe(true);
    expect(fillRect.mock.invocationCallOrder[0]).toBeLessThan(drawImage.mock.invocationCallOrder[0]!);
  });

  it('TestR49_a_scale_that_is_not_a_whole_number_keeps_the_exact_destination', async () => {
    // Layer 1105, square 655: tile on the 655 grid is 163..492 in x (0.25 * 655 = 163.75 floors, 0.75 * 655 = 491.25 ceils).
    await uploadCoreAtlas(image(), cameras, [createAtlasRecord([1105, 655, 880, 655, 450, 450], 2048)], new AllocationLedger());
    const [x, , w] = drawImage.mock.calls[1]!.slice(5, 8) as number[];
    expect(x).toBeCloseTo((163 * 1105) / 655, 9);
    expect(w).toBeCloseTo((329 * 1105) / 655, 9);
  });

  it('TestR49_a_returned_image_of_another_size_is_read_through_the_crop_fractions', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 400, height: 400, close: vi.fn() })));
    await uploadCoreAtlas(sourceOfFile(new Blob(['image']), { width: 400, height: 400 }), cameras, [createAtlasRecord([400, 200, 400, 200, 400, 200], 2048)], new AllocationLedger());
    expect(drawImage.mock.calls[1]!.slice(1, 5)).toEqual([40, 0, 100, 200]);
    expect(drawImage.mock.calls[1]!.slice(5, 9)).toEqual([100, 40, 200, 320]);
  });

  it('TestR35_there_is_no_fixed_cap_so_colour_layers_are_allocated_and_reported_whatever_the_ledger_already_holds', async () => {
    const ledger = new AllocationLedger();
    ledger.trackBytes('everything else', 400 * 1024 * 1024);
    const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([2048, 1000, 1400, 1000, 600, 600], 2048)], ledger);
    expect(result.ok).toBe(true);
    expect(ledger.entries().map((entry) => entry.bytes)).toContain(bytesForTexture({ width: 2048, height: 2048, layers: 6, format: 'RGBA8', mips: true }));
  });
});

describe('uploadCoreAtlas with several images (custom R21, R22, R24)', () => {
  // Atlas 0 (2048 canvas) holds cameras 0, 1; atlas 1 (1024 canvas) holds cameras 2, 3 (camera ids are those of createAtlasRecord's fixture).
  const atlasWith = (ids: string[], squares: number[], canvas: number) => ({ ...createAtlasRecord(squares, canvas), cameraIds: ids });
  const atlases = [atlasWith(['camera-0', 'camera-1'], [400, 300], 2048), atlasWith(['camera-2', 'camera-3'], [500, 200], 1024)];
  const placed = (assignment: (number | null)[]): CameraRecord[] => cameras.map((camera, i) => ({ ...camera, imageIndex: assignment[i] ?? null }));
  // Records which image is open at any moment, so the test can say "one at a time" and "closed after use".
  function countingSource(sizes: { width: number; height: number }[]) {
    const state = { open: 0, peak: 0, opened: [] as number[], closed: 0 };
    const source = sourceFromSetImages({
      sizes,
      open: async (index) => {
        state.open += 1;
        state.peak = Math.max(state.peak, state.open);
        state.opened.push(index);
        return { ok: true, value: { width: sizes[index]!.width, height: sizes[index]!.height, close: () => ((state.open -= 1), (state.closed += 1)) } as unknown as ImageBitmap };
      },
    });
    return { source, state };
  }

  it('custom R24 images are opened one at a time, in order, and every one is closed after use', async () => {
    const { source, state } = countingSource([{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }]);
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger());
    expect(result.ok).toBe(true);
    expect(state.opened).toEqual([0, 1]);
    expect(state.peak).toBe(1);
    expect(state.closed).toBe(2);
  });

  it('custom R22 an image that holds no core camera is not opened', async () => {
    const { source, state } = countingSource([{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }]);
    await uploadCoreAtlas(source, placed([0, 0, null, null, null, null]), atlases, new AllocationLedger());
    expect(state.opened).toEqual([0]);
  });

  it('custom R21 each tile is drawn from the image its camera names, with the square side of that camera\'s atlas', async () => {
    const { source } = countingSource([{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }]);
    await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger());
    // L = 500 (camera 2's square on image 1). Camera 1: square 300 in a 500 layer, trim (0.25,0.1,0.5,0.8) -> tile (75, 30, 150, 240) -> x500/300.
    const camera1 = drawImage.mock.calls[1]!;
    expect(camera1.slice(5, 9).map((value) => Math.round(value as number))).toEqual([125, 50, 250, 400]);
    expect(camera1.slice(1, 5)).toEqual([2048 * 0.1, 0, 2048 * 0.25, 1024]); // read by fractions of image 0
    const camera2 = drawImage.mock.calls[2]!;
    expect(camera2.slice(1, 5)).toEqual([1024 * 0.2, 0, 1024 * 0.25, 512]); // read by fractions of image 1
  });

  it('custom R22 the layer of a camera with no image is neither filled nor drawn, and the layer size ignores its square', async () => {
    const { source } = countingSource([{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }]);
    const result = await uploadCoreAtlas(source, placed([0, null, null, null, null, null]), atlases, new AllocationLedger());
    expect(result.ok && result.value.image.width).toBe(400);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(fillRect).toHaveBeenCalledTimes(1);
    const data = result.ok ? (result.value.image.data as Uint8Array) : new Uint8Array();
    const layerBytes = 400 * 400 * 4;
    expect(data.slice(layerBytes, 2 * layerBytes).every((byte) => byte === 0)).toBe(true);
  });

  it('custom R24 a returned image larger than its canvas gives layers as many times larger', async () => {
    const { source } = countingSource([{ width: 4096, height: 4096 }, { width: 1024, height: 1024 }]);
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger());
    expect(result.ok && result.value.image.width).toBe(800); // camera 0: 400 x 4096 / 2048
  });

  it('custom R24 a returned image smaller than its canvas does not shrink the layers below the stored square sides', async () => {
    const { source } = countingSource([{ width: 1024, height: 1024 }, { width: 512, height: 512 }]);
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger());
    expect(result.ok && result.value.image.width).toBe(500);
  });

  it('custom R24 the layer size is limited by the largest texture the GPU takes', async () => {
    const { source } = countingSource([{ width: 8192, height: 8192 }, { width: 1024, height: 1024 }]);
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger(), 1000);
    expect(result.ok && result.value.image.width).toBe(1000);
  });

  it('custom R24 a cancel stops the upload before the next image is opened, and the image that was open is closed', async () => {
    const controller = new AbortController();
    const state = { opened: [] as number[], closed: 0 };
    const source = sourceFromSetImages({
      sizes: [{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }],
      open: async (index) => {
        state.opened.push(index);
        controller.abort(); // dispose() arrives while the first image is being read
        return { ok: true, value: { width: 2048, height: 2048, close: () => (state.closed += 1) } as unknown as ImageBitmap };
      },
    });
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger(), Number.POSITIVE_INFINITY, controller.signal);
    expect(!result.ok && result.error.code).toBe('aborted');
    expect(state).toEqual({ opened: [0], closed: 1 });
  });

  it('custom R24 an upload cancelled before it starts opens nothing', async () => {
    const { source, state } = countingSource([{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }]);
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger(), Number.POSITIVE_INFINITY, AbortSignal.abort());
    expect(!result.ok && result.error.code).toBe('aborted');
    expect(state.opened).toEqual([]);
  });

  it('custom R24 an image that cannot be opened fails the upload naming it, and the ones opened before are closed', async () => {
    const closed = vi.fn();
    const source = sourceFromSetImages({
      sizes: [{ width: 2048, height: 2048 }, { width: 1024, height: 1024 }],
      open: async (index) => (index === 0 ? { ok: true, value: { width: 2048, height: 2048, close: closed } as unknown as ImageBitmap } : { ok: false, error: { code: 'internal', message: 'missing' } }),
    });
    const result = await uploadCoreAtlas(source, placed([0, 0, 1, 1, null, null]), atlases, new AllocationLedger());
    expect(!result.ok && [result.error.code, result.error.message]).toEqual(['image-unreadable', "The set's image 2 could not be read."]);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  describe('a mask set (palette-snap, mask-mode R10)', () => {
    const palette = [{ hex: '#FF0000' }, { hex: '#00FF00' }];

    it('mask-mode R10 the texture is filtered nearest with no mipmaps, and the ledger counts no mip chain', async () => {
      const ledger = new AllocationLedger();
      const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048)], ledger, Number.POSITIVE_INFINITY, undefined, palette);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect([result.value.minFilter, result.value.magFilter]).toEqual([NearestFilter, NearestFilter]);
      expect(result.value.generateMipmaps).toBe(false);
      expect(ledger.entries().map((entry) => entry.bytes)).toEqual([bytesForTexture({ width: 400, height: 400, layers: 6, format: 'RGBA8', mips: false })]);
    });

    it('mask-mode R10 each tile is read one to one from the returned image, not resampled before it is classified', async () => {
      await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048)], new AllocationLedger(), Number.POSITIVE_INFINITY, undefined, palette);
      expect(drawImage).toHaveBeenCalledTimes(6);
      for (const call of drawImage.mock.calls) {
        const [, , , sourceW, sourceH, , , destW, destH] = call as number[];
        expect([sourceW, sourceH]).toEqual([destW, destH]);
      }
      expect(fillRect).not.toHaveBeenCalled(); // no snapshot-colour padding: outside the tile is none
    });

    it('mask-mode R10 the smooth path is unchanged when no palette is given: linear mip filtering', async () => {
      const result = await uploadCoreAtlas(image(), cameras, [createAtlasRecord([400, 300, 360, 300, 200, 200, 100], 2048)], new AllocationLedger());
      expect(result.ok && [result.value.minFilter, result.value.generateMipmaps]).toEqual([LinearMipmapLinearFilter, true]);
    });
  });
});

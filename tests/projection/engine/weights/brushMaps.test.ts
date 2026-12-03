import type { WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { createBrushMaps } from '../../../../src/projection/engine/weights/brushMaps';

interface Calls {
  requests: number; // readPixels calls
  bands: { fromRow: number; rows: number }[]; // copies out of the GPU buffer
  bound: unknown; // the pack buffer left bound
}

// Only what the maps ask of a renderer here. The GPU buffer "holds" each row's position in the first value of that row.
function fakeRenderer(calls: Calls, width: number): WebGLRenderer {
  const nothing = (): void => {};
  const gl = {
    ALREADY_SIGNALED: 1,
    TIMEOUT_EXPIRED: 2,
    WAIT_FAILED: 3,
    PIXEL_PACK_BUFFER: 4,
    isContextLost: () => false,
    createBuffer: () => ({}),
    bindBuffer: (_target: number, buffer: unknown) => void (calls.bound = buffer),
    bufferData: nothing,
    readPixels: () => void (calls.requests += 1),
    fenceSync: () => ({}),
    flush: nothing,
    clientWaitSync: () => 1,
    getBufferSubData: (_target: number, fromByte: number, out: Uint16Array, at: number, length: number) => {
      const perRow = width * 4;
      const fromRow = fromByte / 2 / perRow;
      calls.bands.push({ fromRow, rows: length / perRow });
      for (let row = 0; row < length / perRow; row += 1) out[at + row * perRow] = fromRow + row;
    },
    deleteSync: nothing,
    deleteBuffer: nothing,
  };
  return {
    getContext: () => gl,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: nothing,
    render: nothing,
    clear: nothing,
    getClearColor: (colour: unknown) => colour,
    getClearAlpha: () => 1,
    setClearColor: nothing,
  } as unknown as WebGLRenderer;
}

describe('createBrushMaps', () => {
  it('engine R68 a tall rectangle is asked of the GPU once and copied out in bands of at most 256 rows', async () => {
    const calls: Calls = { requests: 0, bands: [], bound: null };
    const ledger = new AllocationLedger();
    const created = createBrushMaps(fakeRenderer(calls, 640), 1024, ledger);
    if (!created.ok) throw new Error(created.error.code);
    const before = ledger.totalBytes;
    const reading = created.value.readRect(0, { x0: 0, y0: 100, x1: 640, y1: 700 });
    expect(calls.requests).toBe(1); // taken at once: the maps may change after this call
    expect(calls.bound).toBeNull(); // other reads of the GPU keep working meanwhile
    const pixels = await reading.arrived;
    expect(calls.bands).toEqual([{ fromRow: 0, rows: 256 }, { fromRow: 256, rows: 256 }, { fromRow: 512, rows: 88 }]);
    expect(calls.bound).toBeNull();
    expect(pixels.length).toBe(640 * 600 * 4);
    expect([0, 255, 256, 599].map((row) => pixels[row * 640 * 4])).toEqual([0, 255, 256, 599]);
    expect(ledger.totalBytes).toBe(before); // the copy is freed
  });

  it('engine R70 pixels asked for before the copy arrived are read at once', async () => {
    const calls: Calls = { requests: 0, bands: [], bound: null };
    const created = createBrushMaps(fakeRenderer(calls, 640), 1024, new AllocationLedger());
    if (!created.ok) throw new Error(created.error.code);
    const reading = created.value.readRect(0, { x0: 0, y0: 100, x1: 640, y1: 700 });
    const pixels = reading.now();
    expect(calls.bands).toEqual([{ fromRow: 0, rows: 600 }]);
    expect([pixels.length, pixels[300 * 640 * 4]]).toEqual([640 * 600 * 4, 300]);
    await reading.arrived;
    expect(reading.now()[300 * 640 * 4]).toBe(300); // still answered once the copy is in
  });
});

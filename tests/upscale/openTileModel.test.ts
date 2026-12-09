import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ort from 'onnxruntime-web/webgpu';
import { openTileModel } from '../../src/upscale/openTileModel';
import { UPSCALE_PACKAGE_FILES } from '../../src/upscale/upscalePackage';
import type { PackageCache } from '../../src/modelPackage/packageCache';

vi.mock('onnxruntime-web/webgpu', () => {
  class Tensor {
    constructor(public type: string, public data: Float32Array, public dims: number[]) {}
    dispose = vi.fn();
  }
  return { env: { wasm: {} }, Tensor, InferenceSession: { create: vi.fn() } };
});

const stored: PackageCache = { match: async () => new Response(new Uint8Array([1, 2])), put: async () => undefined };

describe('openTileModel (upscale R6, R9)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('TestR6_the_stored_model_runs_one_256_tile_on_webgpu', async () => {
    const output = { getData: async () => new Float32Array([7]), dispose: vi.fn() };
    const run = vi.fn(async () => ({ out: output }));
    vi.mocked(ort.InferenceSession.create).mockResolvedValue({ inputNames: ['in'], outputNames: ['out'], run } as never);
    vi.stubGlobal('navigator', { gpu: {} });
    const model = await openTileModel(async () => stored, () => 'blob:runtime');
    await expect(model(new Float32Array(3 * 256 * 256))).resolves.toEqual(new Float32Array([7]));
    expect(vi.mocked(ort.InferenceSession.create).mock.calls[0]![1]).toEqual({ executionProviders: ['webgpu'] });
    expect((run.mock.calls[0] as unknown as [Record<string, { dims: number[] }>])[0]['in']!.dims).toEqual([1, 3, 256, 256]);
    expect(output.dispose).toHaveBeenCalledOnce();
    expect(ort.env.wasm.wasmPaths).toEqual({ wasm: 'blob:runtime' });
  });

  it('TestR9_without_webgpu_it_says_so', async () => {
    vi.stubGlobal('navigator', {});
    await expect(openTileModel(async () => stored)).rejects.toThrow(/WebGPU/);
  });

  it('TestR9_a_file_that_is_not_stored_is_an_error', async () => {
    vi.stubGlobal('navigator', { gpu: {} });
    await expect(openTileModel(async () => ({ match: async () => undefined, put: async () => undefined }))).rejects.toThrow(/not downloaded/);
    expect(UPSCALE_PACKAGE_FILES).toHaveLength(2);
  });
});

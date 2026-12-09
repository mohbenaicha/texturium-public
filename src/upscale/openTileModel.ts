import * as ort from 'onnxruntime-web/webgpu';
import { ONNX_RUNTIME_FILE } from '../modelPackage/onnxRuntimeFile';
import { openModelPackageCache, type PackageCache, type PackageFile } from '../modelPackage/packageCache';
import { TILE_PX } from './tileUpscale';
import type { TileModel } from './upscaleImage';
import { UPSCALE_MODEL_FILE } from './upscalePackage';

async function readStored(cache: PackageCache, file: PackageFile): Promise<ArrayBuffer> {
  const response = await cache.match(file.url);
  if (response === undefined) throw new Error('The upscaling model is not downloaded.');
  return response.arrayBuffer();
}

/** Upscale R6, R9: the stored model on WebGPU. It reads only the stored package and never fetches. Runs only in the upscale worker. */
export async function openTileModel(
  openCache: () => Promise<PackageCache> = openModelPackageCache,
  createObjectUrl: (blob: Blob) => string = (blob) => URL.createObjectURL(blob),
): Promise<TileModel> {
  if ((navigator as { gpu?: unknown }).gpu === undefined) throw new Error('This browser has no WebGPU, which upscaling needs.');
  const cache = await openCache();
  const runtime = await readStored(cache, ONNX_RUNTIME_FILE);
  const model = await readStored(cache, UPSCALE_MODEL_FILE);
  ort.env.wasm.wasmPaths = { wasm: createObjectUrl(new Blob([runtime], { type: 'application/wasm' })) }; // the stored runtime, not a file beside the bundle
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['webgpu'] });
  return async (input) => {
    const tensor = new ort.Tensor('float32', input, [1, 3, TILE_PX, TILE_PX]);
    const outputs = await session.run({ [session.inputNames[0]!]: tensor });
    const output = outputs[session.outputNames[0]!]!;
    const data = (await output.getData()) as Float32Array;
    tensor.dispose();
    output.dispose();
    return data;
  };
}

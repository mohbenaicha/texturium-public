import type { PackageFile } from './packageCache';

/** The onnx runtime wasm every package needs, at the version of the bundled onnxruntime-web (masks-package R1, upscale R3). */
export const ONNX_RUNTIME_FILE: PackageFile = {
  id: 'runtime',
  url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/ort-wasm-simd-threaded.jsep.wasm',
  bytes: 21596019,
  sha256: 'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39',
};

import { ONNX_RUNTIME_FILE } from '@shared/modelPackage/onnxRuntimeFile';
import { MODEL_PACKAGE_CACHE_NAME, type PackageFile } from '@shared/modelPackage/packageCache';

export type { PackageFile };
export { isTrustedAddress } from '@shared/modelPackage/trustedAddress';

export const MASKS_PACKAGE_FILES: readonly PackageFile[] = [
  {
    id: 'model',
    url: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx',
    bytes: 22972370,
    sha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  },
  ONNX_RUNTIME_FILE,
];

export const MASKS_PACKAGE_BYTES = MASKS_PACKAGE_FILES.reduce((sum, file) => sum + file.bytes, 0);

/** The model's path inside its repository, which transformers.js asks the cache for (the end of the address it builds). */
export const MODEL_PATH = 'onnx/model_quantized.onnx';

/** Masks-package R5: the Cache Storage entry that holds the verified files. */
export const MASKS_PACKAGE_CACHE_NAME = MODEL_PACKAGE_CACHE_NAME;

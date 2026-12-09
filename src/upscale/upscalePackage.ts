import { ONNX_RUNTIME_FILE } from '../modelPackage/onnxRuntimeFile';
import type { PackageFile } from '../modelPackage/packageCache';

/** Upscale R3: RealESRGAN_x2plus (fp32, BSD-3) at a pinned revision, and the onnx runtime it runs on. */
export const UPSCALE_MODEL_FILE: PackageFile = {
  id: 'model',
  url: 'https://huggingface.co/SceneWorks/real-esrgan-onnx/resolve/09f741bac80a246b407da3ee902bf5f3291b602f/real_esrgan_x2.onnx',
  bytes: 67073434,
  sha256: '7115ba92e8a1bfa63d68558ef006ef3d91273a068d321b1439f8bb1c9179002c',
};

export const UPSCALE_PACKAGE_FILES: readonly PackageFile[] = [UPSCALE_MODEL_FILE, ONNX_RUNTIME_FILE];

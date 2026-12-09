import { describe, expect, it } from 'vitest';
import { MASKS_PACKAGE_FILES } from '../../src/materialMasks/package/masksPackageManifest';
import { isTrustedAddress } from '../../src/modelPackage/trustedAddress';
import { UPSCALE_PACKAGE_FILES } from '../../src/upscale/upscalePackage';

describe('the upscale package (upscale R3)', () => {
  it('TestR3_the_model_is_pinned_to_a_revision_with_its_size_and_hash', () => {
    const model = UPSCALE_PACKAGE_FILES.find((file) => file.id === 'model')!;
    expect(model).toEqual({
      id: 'model',
      url: 'https://huggingface.co/SceneWorks/real-esrgan-onnx/resolve/09f741bac80a246b407da3ee902bf5f3291b602f/real_esrgan_x2.onnx',
      bytes: 67073434,
      sha256: '7115ba92e8a1bfa63d68558ef006ef3d91273a068d321b1439f8bb1c9179002c',
    });
    expect(UPSCALE_PACKAGE_FILES.every((file) => isTrustedAddress(file.url))).toBe(true);
  });

  it('TestR3_the_runtime_is_the_masks_package_file_so_it_is_stored_once', () => {
    expect(UPSCALE_PACKAGE_FILES.find((file) => file.id === 'runtime')).toEqual(MASKS_PACKAGE_FILES.find((file) => file.id === 'runtime'));
  });
});

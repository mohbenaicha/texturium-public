import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODEL_PACKAGE_CACHE_NAME, listMissingFiles, openModelPackageCache, type PackageCache, type PackageFile } from '../../src/modelPackage/packageCache';

const files: PackageFile[] = [
  { id: 'a', url: 'https://huggingface.co/a', bytes: 1, sha256: 'x' },
  { id: 'b', url: 'https://huggingface.co/b', bytes: 2, sha256: 'y' },
];

const cacheHolding = (...urls: string[]): PackageCache => ({ match: async (url) => (urls.includes(url) ? new Response('x') : undefined), put: async () => undefined });

describe('package cache (upscale R3, R4)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('TestR4_only_the_files_not_stored_are_missing', async () => {
    await expect(listMissingFiles(cacheHolding('https://huggingface.co/a'), files)).resolves.toEqual([files[1]]);
    await expect(listMissingFiles(cacheHolding(), files)).resolves.toEqual(files);
    await expect(listMissingFiles(cacheHolding(files[0]!.url, files[1]!.url), files)).resolves.toEqual([]);
  });

  it('TestR3_both_packages_use_the_one_cache_entry', async () => {
    const open = vi.fn(async () => cacheHolding());
    vi.stubGlobal('caches', { open });
    await openModelPackageCache();
    expect(open).toHaveBeenCalledWith(MODEL_PACKAGE_CACHE_NAME);
    expect(MODEL_PACKAGE_CACHE_NAME).toBe('pbrtopia-masks-package-v1');
  });
});

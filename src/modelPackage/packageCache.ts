/** One file of a downloaded package: where it is fetched from, how big it is and the SHA-256 it must have. */
export interface PackageFile {
  id: string;
  url: string;
  bytes: number;
  sha256: string;
}

/** The two methods of the Cache Storage entry that a package uses (a test gives a memory one). */
export interface PackageCache {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
}

/** One entry for every package, keyed by file address, so a file two packages share is stored once. The name predates the sharing. */
export const MODEL_PACKAGE_CACHE_NAME = 'pbrtopia-masks-package-v1';

/** Throws where Cache Storage does not exist. */
export function openModelPackageCache(): Promise<PackageCache> {
  return caches.open(MODEL_PACKAGE_CACHE_NAME);
}

/** The files of a package that are not stored yet, in the package's order. */
export async function listMissingFiles(cache: PackageCache, files: readonly PackageFile[]): Promise<PackageFile[]> {
  const missing: PackageFile[] = [];
  for (const file of files) {
    if ((await cache.match(file.url)) === undefined) missing.push(file);
  }
  return missing;
}

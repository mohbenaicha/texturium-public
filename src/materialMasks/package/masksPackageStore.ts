import { listMissingFiles, openModelPackageCache, type PackageCache } from '@shared/modelPackage/packageCache';
import { MASKS_PACKAGE_FILES, type PackageFile } from './masksPackageManifest';

export type { PackageCache };

/** Masks-package R5: the stored package, kept in the origin's Cache Storage (the webview's own storage in the exe). Throws where Cache Storage does not exist. */
export function openMasksPackageCache(): Promise<PackageCache> {
  return openModelPackageCache();
}

/** Masks-package R5: the package is installed when every file of it is stored. */
export async function isMasksPackageInstalled(cache: PackageCache, files: readonly PackageFile[] = MASKS_PACKAGE_FILES): Promise<boolean> {
  return (await listMissingFiles(cache, files)).length === 0;
}

import { downloadModelFiles, type PackageDownloadOutcome, type PackageProgress } from '@shared/modelPackage/downloadModelFiles';
import { MASKS_PACKAGE_FILES, type PackageFile } from './masksPackageManifest';
import type { PackageCache } from './masksPackageStore';

export type { PackageDownloadOutcome, PackageProgress };

interface DownloadDeps {
  cache: PackageCache;
  files?: readonly PackageFile[];
  fetchFile?: (url: string, init: { signal?: AbortSignal }) => Promise<Response>;
}

/** Masks-package R3-R5, R8, R9: the shared package download over the two files of the masks package. */
export function downloadMasksPackage(deps: DownloadDeps, options: { signal?: AbortSignal; onProgress?: (progress: PackageProgress) => void }): Promise<PackageDownloadOutcome> {
  return downloadModelFiles({ ...deps, files: deps.files ?? MASKS_PACKAGE_FILES }, options);
}

import { projectStoreNames } from '../../appId';
import type { ExportOutcome, ProjectStore } from '../ProjectStore';
import { PROJECT_SCHEMA_VERSION } from '../records/projectRecords';
import type { SavedSetRecord } from '../records/savedSetRecord';
import { storeFailure, type StoreResult } from '../storeError';
import { encodeBrushTiles, type SetTile } from './brushTilesFile';
import { encodeJsonBytes, isDeflatable, streamZipEntries, type ZipFileEntry } from './streamZipEntries';
import { referencedBlobKeys } from './referencedBlobKeys';
import { MANIFEST_PATH, PROJECT_PATH, TILES_PATH, blobEntryPath, setRecordPath, type ExportManifest } from './zipFormat';

export type ExportSource = Pick<ProjectStore, 'loadProject' | 'loadSet' | 'loadBrushTiles' | 'readBlob'>;

const encodeJson = encodeJsonBytes;

async function planEntries(source: ExportSource, projectId: string, zipApp: string): Promise<StoreResult<{ entries: ZipFileEntry[]; manifest: ExportManifest; omittedPictures: number }>> {
  const loaded = await source.loadProject(projectId);
  if (!loaded.ok) return loaded;
  const project = { ...loaded.value };
  delete project.thumbnailKey; // the thumbnail is rebuilt when the project is opened
  // A picture whose file is gone is left out with its slots, and counted, instead of failing the whole export (textures R16).
  const pictureFiles = new Map<string, Blob>();
  const missingPictureIds = new Set<string>();
  for (const picture of project.pictures) {
    const blob = await source.readBlob(projectId, picture.blobKey);
    if (blob === null) missingPictureIds.add(picture.id);
    else pictureFiles.set(picture.blobKey, blob);
  }
  project.pictures = project.pictures.filter((picture) => !missingPictureIds.has(picture.id));
  project.slots = project.slots.filter((slot) => !missingPictureIds.has(slot.pictureId));
  const sets: SavedSetRecord[] = [];
  const tiles: SetTile[] = [];
  for (const setId of project.setIds) {
    const set = await source.loadSet(setId);
    if (!set.ok) return set;
    sets.push(set.value);
    const setTiles = await source.loadBrushTiles(setId);
    if (!setTiles.ok) return setTiles;
    tiles.push(...setTiles.value.map((tile) => ({ ...tile, setId })));
  }

  const entries: ZipFileEntry[] = [];
  const addBytes = (path: string, content: Uint8Array, deflate = true): void => void entries.push({ path, size: content.byteLength, deflate, content });
  addBytes(PROJECT_PATH, encodeJson(project));
  for (const set of sets) addBytes(setRecordPath(set.id), encodeJson(set));
  addBytes(TILES_PATH, encodeBrushTiles(tiles));
  for (const key of referencedBlobKeys(project, sets)) {
    const blob = pictureFiles.get(key) ?? (await source.readBlob(projectId, key));
    if (blob === null) return storeFailure('not-found', `The project's file "${key}" is missing, so it cannot be exported.`);
    entries.push({ path: blobEntryPath(key), size: blob.size, deflate: isDeflatable(key), content: blob });
  }
  const manifest: ExportManifest = { app: zipApp,schemaVersion: PROJECT_SCHEMA_VERSION, exportedAt: new Date().toISOString(), projectId, files: entries.map((entry) => ({ path: entry.path, bytes: entry.size })) };
  return { ok: true, value: { entries, manifest, omittedPictures: missingPictureIds.size } };
}

/**
 * Streams the project as a zip into `sink`: manifest, records, tiles, then its files, one chunk at a time and waiting for the sink between chunks.
 * `onProgress(done, total)` counts entries including the manifest. Pictures whose file is missing are left out and counted in the outcome.
 */
export async function exportProjectZip(source: ExportSource, projectId: string, sink: WritableStream<Uint8Array>, onProgress?: (done: number, total: number) => void, options: { appId?: string } = {}): Promise<StoreResult<ExportOutcome>> {
  const zipApp = projectStoreNames(options.appId).zipApp;
  const planned = await planEntries(source, projectId, zipApp).catch(() => storeFailure('aborted', 'The project\'s files could not be read.')); // a storage error while reading is a failed export, not a throw
  if (!planned.ok) {
    await sink.abort().catch(() => undefined); // a file the user picked would otherwise stay open
    return planned;
  }
  const { entries, manifest, omittedPictures } = planned.value;
  const all: ZipFileEntry[] = [{ path: MANIFEST_PATH, size: 0, deflate: true, content: encodeJson(manifest) }, ...entries];
  const streamed = await streamZipEntries(all, sink, onProgress);
  return streamed.ok ? { ok: true, value: { omittedPictures } } : streamed;
}

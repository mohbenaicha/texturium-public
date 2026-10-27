import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { ExportOutcome, ProjectStore } from '../ProjectStore';
import { PROJECT_SCHEMA_VERSION } from '../records/projectRecords';
import type { SavedSetRecord } from '../records/savedSetRecord';
import { storeFailure, type StoreResult } from '../storeError';
import { encodeBrushTiles, type SetTile } from './brushTilesFile';
import { APP_NAME, MANIFEST_PATH, PROJECT_PATH, TILES_PATH, blobEntryPath, referencedBlobKeys, setRecordPath, type ExportManifest } from './zipFormat';

export type ExportSource = Pick<ProjectStore, 'loadProject' | 'loadSet' | 'loadBrushTiles' | 'readBlob'>;

interface PlannedEntry {
  path: string;
  size: number;
  deflate: boolean;
  content: Uint8Array | Blob;
}

const CHUNK_BYTES = 64 * 1024;
const encodeJson = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const STORED_AS_IS = /\.(png|jpe?g)$/i; // already compressed

async function planEntries(source: ExportSource, projectId: string): Promise<StoreResult<{ entries: PlannedEntry[]; manifest: ExportManifest; omittedPictures: number }>> {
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

  const entries: PlannedEntry[] = [];
  const addBytes = (path: string, content: Uint8Array, deflate = true): void => void entries.push({ path, size: content.byteLength, deflate, content });
  addBytes(PROJECT_PATH, encodeJson(project));
  for (const set of sets) addBytes(setRecordPath(set.id), encodeJson(set));
  addBytes(TILES_PATH, encodeBrushTiles(tiles));
  for (const key of referencedBlobKeys(project, sets)) {
    const blob = pictureFiles.get(key) ?? (await source.readBlob(projectId, key));
    if (blob === null) return storeFailure('not-found', `The project's file "${key}" is missing, so it cannot be exported.`);
    entries.push({ path: blobEntryPath(key), size: blob.size, deflate: !STORED_AS_IS.test(key), content: blob });
  }
  const manifest: ExportManifest = { app: APP_NAME, schemaVersion: PROJECT_SCHEMA_VERSION, exportedAt: new Date().toISOString(), projectId, files: entries.map((entry) => ({ path: entry.path, bytes: entry.size })) };
  return { ok: true, value: { entries, manifest, omittedPictures: missingPictureIds.size } };
}

async function* chunksOf(content: Uint8Array | Blob): AsyncGenerator<Uint8Array> {
  if (content instanceof Blob) {
    const reader = content.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  }
  for (let at = 0; at < content.byteLength; at += CHUNK_BYTES) yield content.subarray(at, at + CHUNK_BYTES);
}

/**
 * Streams the project as a zip into `sink`: manifest, records, tiles, then its files, one chunk at a time and waiting for the sink between chunks.
 * `onProgress(done, total)` counts entries including the manifest. Pictures whose file is missing are left out and counted in the outcome.
 */
export async function exportProjectZip(source: ExportSource, projectId: string, sink: WritableStream<Uint8Array>, onProgress?: (done: number, total: number) => void): Promise<StoreResult<ExportOutcome>> {
  const planned = await planEntries(source, projectId).catch(() => storeFailure('aborted', 'The project\'s files could not be read.')); // a storage error while reading is a failed export, not a throw
  if (!planned.ok) {
    await sink.abort().catch(() => undefined); // a file the user picked would otherwise stay open
    return planned;
  }
  const { entries, manifest, omittedPictures } = planned.value;
  const all: PlannedEntry[] = [{ path: MANIFEST_PATH, size: 0, deflate: true, content: encodeJson(manifest) }, ...entries];

  const writer = sink.getWriter();
  let sinkFailure: unknown;
  const written: Promise<void>[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) sinkFailure = error;
    else written.push(writer.write(chunk).catch((cause: unknown) => void (sinkFailure ??= cause)));
  });
  try {
    for (const [index, entry] of all.entries()) {
      const file = entry.deflate ? new ZipDeflate(entry.path, { level: 6 }) : new ZipPassThrough(entry.path);
      zip.add(file);
      for await (const chunk of chunksOf(entry.content)) {
        file.push(chunk, false);
        await writer.ready;
        if (sinkFailure !== undefined) throw sinkFailure;
      }
      file.push(new Uint8Array(0), true);
      onProgress?.(index + 1, all.length);
    }
    zip.end();
    await Promise.all(written);
    if (sinkFailure !== undefined) throw sinkFailure;
    await writer.close();
    return { ok: true, value: { omittedPictures } };
  } catch {
    await writer.abort().catch(() => undefined);
    return storeFailure('aborted', 'The zip could not be written.');
  }
}

import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import type { ProjectStore } from '../ProjectStore';
import { isValidTile } from '../operations/setOperations';
import { migrateProjectRecord } from '../records/migrateProjectRecord';
import { CURRENT_SCHEMA_VERSION, type ProjectRecord } from '../records/projectRecords';
import { migrateSavedSetRecord, type SavedSetRecord } from '../records/savedSetRecord';
import { isSafeProjectId } from '../storage/BlobStore';
import { storeFailure, type StoreError, type StoreResult } from '../storeError';
import { decodeBrushTiles, type SetTile } from './brushTilesFile';
import { reidentifyImport, type ImportedParts } from './reidentifyImport';
import { APP_NAME, ZIP_LIMITS, classifyEntryPath, referencedBlobKeys, type EntryKind, type ExportManifest } from './zipFormat';

export type ImportTarget = Pick<ProjectStore, 'writeBlob' | 'restoreProject' | 'deleteProjects'>;

export interface ImportOptions {
  newId?: () => string; // for the fresh ids of the project and its sets; a uuid by default
}

const SLICE_BYTES = 16 * 1024; // how much is given to the unzipper at a time, which bounds what one step can unpack
const END_RECORD_BYTES = 22; // the end-of-central-directory record of a zip without a comment

function isEndRecord(tail: Uint8Array): boolean {
  return tail.length === END_RECORD_BYTES && tail[0] === 0x50 && tail[1] === 0x4b && tail[2] === 0x05 && tail[3] === 0x06 && tail[20] === 0 && tail[21] === 0;
}

interface FinishedEntry {
  kind: EntryKind;
  name: string;
  chunks: Uint8Array[];
  size: number;
}

class Rejection extends Error {
  constructor(readonly storeError: StoreError) {
    super(storeError.message);
  }
}
const reject = (message: string, code: StoreError['code'] = 'corrupt'): never => {
  throw new Rejection(storeFailure(code, message).error);
};

const RANK = { manifest: 0, project: 1, set: 2, tiles: 3, blob: 4 } as const;
const OPTIONAL_REPEAT: ReadonlySet<EntryKind['kind']> = new Set(['set', 'blob']); // the kinds that may come more than once
const shorten = (name: string): string => (name.length > 60 ? `${name.slice(0, 60)}...` : name);

function concatChunks(entry: FinishedEntry): Uint8Array {
  const bytes = new Uint8Array(entry.size);
  let at = 0;
  for (const chunk of entry.chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

function concatBytes(first: Uint8Array, second: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(first.length + second.length);
  bytes.set(first);
  bytes.set(second, first.length);
  return bytes;
}

function parseJson(entry: FinishedEntry): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(concatChunks(entry)));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // falls through to the rejection
  }
  return reject(`"${shorten(entry.name)}" in the zip is not readable.`);
}

function readManifest(entry: FinishedEntry): ExportManifest {
  const raw = parseJson(entry);
  if (raw['app'] !== APP_NAME) reject('This zip was not made by Texture Lab.');
  const version = raw['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) reject('The zip\'s manifest has no valid version.');
  if ((version as number) > CURRENT_SCHEMA_VERSION) reject('This zip was made by a newer version of Texture Lab.', 'schema-too-new');
  const files = raw['files'];
  if (typeof raw['projectId'] !== 'string' || !Array.isArray(files) || files.length > ZIP_LIMITS.maxEntries) reject('The zip\'s manifest is damaged.');
  for (const file of files as unknown[]) {
    const item = file as Record<string, unknown> | null;
    if (typeof item !== 'object' || item === null || typeof item['path'] !== 'string' || typeof item['bytes'] !== 'number' || !Number.isInteger(item['bytes']) || item['bytes'] < 0) reject('The zip\'s manifest is damaged.');
  }
  return raw as unknown as ExportManifest;
}

/**
 * Reads a project zip a chunk at a time (one entry in memory at a time) and stores it as a new project: its files first, then the records in one transaction.
 * Anything wrong with the zip is `corrupt` (or `schema-too-new`) with the reason, and nothing is left behind. `onProgress(done, total)` counts entries.
 */
export async function importProjectZip(store: ImportTarget, source: ReadableStream<Uint8Array>, onProgress?: (done: number, total: number) => void, options: ImportOptions = {}): Promise<StoreResult<ProjectRecord>> {
  const newId = options.newId ?? (() => crypto.randomUUID());
  let failure: StoreError | undefined;
  let manifest: ExportManifest | undefined;
  let project: ProjectRecord | undefined;
  const sets = new Map<string, SavedSetRecord>();
  let tiles: SetTile[] = [];
  let tilesSeen = false;
  let tail = new Uint8Array(0); // the last bytes of the source, where the end record must be
  let processed = 0;
  let plan: { mapped: ReturnType<typeof reidentifyImport>; referenced: Set<string>; received: Set<string>; projectId: string } | undefined;
  let blobsWritten = false;
  let pending: Promise<void> = Promise.resolve();

  const fail = (error: unknown, fallback = 'The zip could not be imported.'): void => {
    failure ??= error instanceof Rejection ? error.storeError : storeFailure('corrupt', typeof error === 'string' ? error : fallback).error;
  };
  const queue = (work: () => Promise<void>): void => {
    pending = pending.then(async () => {
      if (failure) return;
      try {
        await work();
      } catch (error) {
        fail(error);
      }
    });
  };

  async function chooseIdentities(): Promise<NonNullable<typeof plan>> {
    if (!manifest || !project) return reject('The zip has no project record.');
    if (manifest.projectId !== project.id) reject('The zip\'s manifest and project record name different projects.');
    const listed = [...project.setIds].sort();
    const present = [...sets.keys()].sort();
    if (listed.length !== present.length || listed.some((id, index) => id !== present[index])) reject('The project\'s set list does not match the sets in the zip.');
    const projectId = newId(); // never the zip's own id: the files are written before the records, so the ids must be ours alone
    const setIds = new Map<string, string>();
    for (const id of sets.keys()) setIds.set(id, newId()); // set ids are global, so two imports of one zip would collide on them too
    const parts: ImportedParts = { project, sets: [...sets.values()], tiles };
    return { mapped: reidentifyImport(parts, { projectId, setIds }), referenced: new Set(referencedBlobKeys(project, parts.sets)), received: new Set(), projectId };
  }

  async function processEntry(entry: FinishedEntry): Promise<void> {
    const position = processed;
    processed += 1;
    if (entry.kind.kind === 'manifest') {
      manifest = readManifest(entry);
    } else {
      const listed = manifest?.files[position - 1];
      if (listed === undefined || listed.path !== entry.name) reject(`"${shorten(entry.name)}" is not what the zip's manifest lists here.`);
      if (listed!.bytes !== entry.size) reject(`"${shorten(entry.name)}" has a different size than the manifest says.`);
    }
    const kind = entry.kind;
    if (kind.kind === 'project') {
      const record = migrateProjectRecord(parseJson(entry));
      if (!record.ok) throw new Rejection(record.error);
      if (!isSafeProjectId(record.value.id)) reject('The project record has an id that cannot be used.');
      project = record.value;
    } else if (kind.kind === 'set') {
      const record = migrateSavedSetRecord(parseJson(entry));
      if (!record.ok) throw new Rejection(record.error);
      if (record.value.id !== kind.setId || record.value.projectId !== project?.id) reject(`The set "${shorten(kind.setId)}" does not belong to this project.`);
      sets.set(record.value.id, record.value);
    } else if (kind.kind === 'tiles') {
      const decoded = decodeBrushTiles(concatChunks(entry));
      if (!decoded.ok) throw new Rejection(decoded.error);
      for (const tile of decoded.value) if (!isValidTile(tile) || !sets.has(tile.setId)) reject('The brush tile file has a tile that does not fit the project.');
      tiles = decoded.value;
      tilesSeen = true;
    } else if (kind.kind === 'blob') {
      plan ??= await chooseIdentities();
      if (!plan.referenced.has(kind.key)) reject(`The zip has a file the project does not use: "${shorten(kind.key)}".`);
      const written = await store.writeBlob(plan.projectId, plan.mapped.mapKey(kind.key), new Blob(entry.chunks as BlobPart[]));
      blobsWritten = true;
      if (!written.ok) throw new Rejection(written.error);
      plan.received.add(kind.key);
    }
    onProgress?.(processed, 1 + (manifest?.files.length ?? 0));
  }

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  let entryCount = 0;
  let lastRank = -1;
  let open = false;
  const seen = new Set<string>();
  unzip.onfile = (file) => {
    if (failure) return file.terminate();
    entryCount += 1;
    const kind = classifyEntryPath(file.name);
    if (entryCount > ZIP_LIMITS.maxEntries) fail('The zip has too many entries.');
    else if (kind === null) fail(`The zip has an entry that does not belong: "${shorten(file.name)}".`);
    else if (entryCount === 1 && kind.kind !== 'manifest') fail('The zip does not start with its manifest.');
    else if (RANK[kind.kind] < lastRank || (RANK[kind.kind] === lastRank && !OPTIONAL_REPEAT.has(kind.kind))) fail(`"${shorten(file.name)}" is out of order in the zip.`);
    else if (seen.has(file.name)) fail(`The zip has "${shorten(file.name)}" twice.`);
    if (failure || kind === null) return file.terminate();
    lastRank = RANK[kind.kind];
    seen.add(file.name);
    const cap = kind.kind === 'blob' ? ZIP_LIMITS.maxBlobBytes : ZIP_LIMITS.maxRecordBytes;
    if (file.originalSize !== undefined && file.originalSize > cap) {
      fail(`"${shorten(file.name)}" in the zip is too large.`);
      return file.terminate();
    }
    const entry: FinishedEntry = { kind, name: file.name, chunks: [], size: 0 };
    open = true;
    file.ondata = (error, chunk, final) => {
      if (failure) return;
      if (error) return fail('The zip is damaged.');
      entry.size += chunk.length;
      if (entry.size > cap) {
        fail(`"${shorten(file.name)}" in the zip is too large.`);
        return file.terminate();
      }
      entry.chunks.push(chunk);
      if (final) {
        open = false;
        queue(() => processEntry(entry));
      }
    };
    try {
      file.start();
    } catch {
      fail('The zip uses a kind of compression that cannot be read.');
    }
  };

  const push = (chunk: Uint8Array, final: boolean): void => {
    try {
      unzip.push(chunk, final);
    } catch {
      fail('This is not a readable zip file.');
    }
  };

  const reader = source.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tail = value.length >= END_RECORD_BYTES ? value.slice(-END_RECORD_BYTES) : concatBytes(tail, value).slice(-END_RECORD_BYTES);
      for (let at = 0; at < value.length && !failure; at += SLICE_BYTES) {
        push(value.subarray(at, at + SLICE_BYTES), false);
        await pending; // the entries this slice finished are handled before the next slice is unpacked
      }
      if (failure) break;
    }
    if (!failure) {
      push(new Uint8Array(0), true);
      await pending;
    }
    if (!failure && (manifest === undefined || processed === 0)) fail('The zip has no manifest.');
    if (!failure && manifest && (open || processed !== 1 + manifest.files.length || !tilesSeen || !isEndRecord(tail))) fail('The zip is cut off or incomplete.');
    if (!failure) {
      queue(async () => {
        plan ??= await chooseIdentities();
        const missing = [...plan.referenced].find((key) => !plan!.received.has(key));
        if (missing !== undefined) reject(`The zip is missing the file "${shorten(missing)}".`);
      });
      await pending;
    }
  } catch {
    fail('The zip could not be read.');
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  const cleanUp = async (projectId: string): Promise<void> => {
    if (blobsWritten) await store.deleteProjects([projectId]); // the id is fresh, so only this import's files are under it
  };

  if (failure || !plan) {
    if (plan) await cleanUp(plan.projectId);
    return { ok: false, error: failure ?? storeFailure('corrupt', 'The zip could not be imported.').error };
  }
  const restored = await store.restoreProject(plan.mapped.parts);
  if (!restored.ok) await cleanUp(plan.projectId);
  return restored;
}

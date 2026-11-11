import { isValidTile } from '../operations/setOperations';
import { migrateProjectRecord } from '../records/migrateProjectRecord';
import type { ProjectRecord } from '../records/projectRecords';
import { migrateSavedSetRecord, type SavedSetRecord } from '../records/savedSetRecord';
import { isSafeProjectId } from '../storage/BlobStore';
import type { ProjectStore } from '../ProjectStore';
import { StoreAbort } from '../storeError';
import { decodeBrushTiles, type SetTile } from './brushTilesFile';
import type { ZipEntry } from './readZipEntries';
import { reidentifyImport, type ImportedParts } from './reidentifyImport';
import { concatEntryBytes, parseJsonEntry, readManifestEntry } from './zipEntryContent';
import { reject, shorten } from './zipRejection';
import { referencedBlobKeys } from './referencedBlobKeys';
import type { ExportManifest } from './zipFormat';

export type ImportTarget = Pick<ProjectStore, 'writeBlob' | 'restoreProject' | 'deleteProjects'>;

interface ImportPlan {
  mapped: ReturnType<typeof reidentifyImport>;
  referenced: Set<string>;
  received: Set<string>;
  projectId: string;
}

interface ZipEntryProcessor {
  process(entry: ZipEntry): Promise<void>; // entries one at a time, in zip order
  hasManifest(): boolean;
  isComplete(): boolean; // every entry the manifest lists was processed, and the tiles file was seen
  finish(): Promise<ImportedParts>; // rejects when a file the records point to never came; the records under the fresh ids
  writtenProjectId(): string | undefined; // the fresh project id once a file was written under it
}

/** Checks each entry against the manifest and the record rules, writes the blobs under fresh ids and collects the records. */
export function createZipEntryProcessor(store: Pick<ImportTarget, 'writeBlob'>, newId: () => string, onProgress?: (done: number, total: number) => void, appId?: string): ZipEntryProcessor {
  let manifest: ExportManifest | undefined;
  let project: ProjectRecord | undefined;
  const sets = new Map<string, SavedSetRecord>();
  let tiles: SetTile[] = [];
  let tilesSeen = false;
  let processed = 0;
  let plan: ImportPlan | undefined;
  let blobsWritten = false;

  async function chooseIdentities(): Promise<ImportPlan> {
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

  async function process(entry: ZipEntry): Promise<void> {
    const position = processed;
    processed += 1;
    if (entry.kind.kind === 'manifest') {
      manifest = readManifestEntry(entry, appId);
    } else {
      const listed = manifest?.files[position - 1];
      if (listed === undefined || listed.path !== entry.name) reject(`"${shorten(entry.name)}" is not what the zip's manifest lists here.`);
      if (listed!.bytes !== entry.size) reject(`"${shorten(entry.name)}" has a different size than the manifest says.`);
    }
    const kind = entry.kind;
    if (kind.kind === 'project') {
      const record = migrateProjectRecord(parseJsonEntry(entry));
      if (!record.ok) throw new StoreAbort(record.error);
      if (!isSafeProjectId(record.value.id)) reject('The project record has an id that cannot be used.');
      project = record.value;
    } else if (kind.kind === 'set') {
      const record = migrateSavedSetRecord(parseJsonEntry(entry));
      if (!record.ok) throw new StoreAbort(record.error);
      if (record.value.id !== kind.setId || record.value.projectId !== project?.id) reject(`The set "${shorten(kind.setId)}" does not belong to this project.`);
      sets.set(record.value.id, record.value);
    } else if (kind.kind === 'tiles') {
      const decoded = decodeBrushTiles(concatEntryBytes(entry));
      if (!decoded.ok) throw new StoreAbort(decoded.error);
      for (const tile of decoded.value) if (!isValidTile(tile) || !sets.has(tile.setId)) reject('The brush tile file has a tile that does not fit the project.');
      tiles = decoded.value;
      tilesSeen = true;
    } else if (kind.kind === 'blob') {
      plan ??= await chooseIdentities();
      if (!plan.referenced.has(kind.key)) reject(`The zip has a file the project does not use: "${shorten(kind.key)}".`);
      const written = await store.writeBlob(plan.projectId, plan.mapped.mapKey(kind.key), new Blob(entry.chunks as BlobPart[]));
      blobsWritten = true;
      if (!written.ok) throw new StoreAbort(written.error);
      plan.received.add(kind.key);
    }
    onProgress?.(processed, 1 + (manifest?.files.length ?? 0));
  }

  return {
    process,
    hasManifest: () => manifest !== undefined && processed > 0,
    isComplete: () => manifest !== undefined && processed === 1 + manifest.files.length && tilesSeen,
    async finish() {
      plan ??= await chooseIdentities();
      const missing = [...plan.referenced].find((key) => !plan!.received.has(key));
      if (missing !== undefined) reject(`The zip is missing the file "${shorten(missing)}".`);
      return plan.mapped.parts;
    },
    writtenProjectId: () => (plan && blobsWritten ? plan.projectId : undefined),
  };
}

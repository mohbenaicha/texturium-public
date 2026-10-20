import type { NewProjectInput, ProjectStore } from '../ProjectStore';
import { MODEL_BLOB_KEY, THUMBNAIL_MARKER, textureBlobKey } from '../records/blobKeys';
import { migrateProjectRecord } from '../records/migrateProjectRecord';
import { CURRENT_SCHEMA_VERSION, normalizeProjectName, summarizeProject, type ProjectRecord, type ProjectSummary, type TextureRecord } from '../records/projectRecords';
import { StoreAbort } from '../storage/indexedDbRecords';
import { storeFailure } from '../storeError';
import { readProjectOrAbort, storeSucceeded, timestampOf, type StoreContext } from './storeContext';

type ProjectMethods = Pick<
  ProjectStore,
  'listProjects' | 'createProject' | 'loadProject' | 'saveProject' | 'replaceProjectModel' | 'renameProject' | 'deleteProjects' | 'saveThumbnail' | 'loadThumbnail' | 'readBlob' | 'writeBlob'
>;

const badNameFailure = () => storeFailure('corrupt', 'A project name needs 1 to 120 characters.');

export function createProjectOperations(context: StoreContext): ProjectMethods {
  const { database, blobs } = context;

  async function deleteOneProject(id: string) {
    const removedBlobs = await blobs.deleteProject(id); // first: if this fails the project stays listed and can be deleted again
    if (!removedBlobs.ok) return removedBlobs;
    return database.run(['projects', 'sets', 'brushTiles', 'thumbnails'], 'readwrite', async (tx) => {
      for (const set of await tx.listSetsOfProject(id)) {
        await tx.removeTilesOfSet(set.id);
        await tx.remove('sets', set.id);
      }
      await tx.remove('thumbnails', id);
      await tx.remove('projects', id);
    });
  }

  return {
    async listProjects() {
      const stored = await database.run(['projects'], 'readonly', (tx) => tx.listProjectsNewestFirst());
      if (!stored.ok) return stored;
      const summaries: ProjectSummary[] = [];
      for (const raw of stored.value) {
        const loaded = migrateProjectRecord(raw);
        if (loaded.ok) summaries.push(summarizeProject(loaded.value));
      }
      return { ok: true, value: summaries };
    },

    async createProject(input: NewProjectInput) {
      const name = normalizeProjectName(input.name);
      if (name === null) return badNameFailure();
      const id = context.newId();
      const stamp = timestampOf(context);
      const textures: TextureRecord[] = [];
      const files: [string, Blob][] = [[MODEL_BLOB_KEY, input.model]];
      for (const texture of input.textures) {
        const blobKey = textureBlobKey(texture.materialName, texture.channel, textures.map((record) => record.blobKey));
        textures.push({ materialName: texture.materialName, channel: texture.channel, blobKey, width: texture.width, height: texture.height, colorSpace: texture.colorSpace, source: 'file' });
        files.push([blobKey, texture.blob]);
      }
      const record: ProjectRecord = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        id,
        name,
        createdAt: stamp,
        updatedAt: stamp,
        mesh: input.mesh,
        modelBlobKey: MODEL_BLOB_KEY,
        textures,
        generate: input.generate,
        setIds: [],
      };
      // Files first, record last: a project is listed only once everything it points to is stored.
      for (const [key, blob] of files) {
        const written = await blobs.put(id, key, blob);
        if (!written.ok) {
          await blobs.deleteProject(id);
          return written;
        }
      }
      const saved = await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', record));
      if (!saved.ok) {
        await blobs.deleteProject(id);
        return saved;
      }
      return { ok: true, value: record };
    },

    loadProject: (id) => database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, id)),

    saveProject: (record) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        const stored = await readProjectOrAbort(tx, record.id);
        const name = normalizeProjectName(record.name);
        if (name === null) throw new StoreAbort(badNameFailure().error);
        const next: ProjectRecord = {
          ...record,
          name,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          setIds: stored.setIds,
          // The model, its mesh record and its file textures belong to the store (`replaceProjectModel`), like the set ids and the bakes.
          modelBlobKey: stored.modelBlobKey,
          mesh: stored.mesh,
          textures: stored.textures,
          updatedAt: timestampOf(context),
        };
        if (stored.thumbnailKey === undefined) delete next.thumbnailKey;
        else next.thumbnailKey = stored.thumbnailKey;
        await tx.put('projects', next);
      }),

    replaceProjectModel: (id, model) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        const stored = await readProjectOrAbort(tx, id);
        await tx.put('projects', {
          ...stored,
          modelBlobKey: model.modelBlobKey,
          mesh: model.mesh,
          textures: stored.textures.filter((texture) => texture.source === 'baked'), // the file textures belong to the old model
          updatedAt: timestampOf(context),
        });
      }),

    renameProject: (id, newName) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        const stored = await readProjectOrAbort(tx, id);
        const name = normalizeProjectName(newName);
        if (name === null) throw new StoreAbort(badNameFailure().error);
        await tx.put('projects', { ...stored, name, updatedAt: timestampOf(context) });
      }),

    async deleteProjects(ids, onProgress) {
      for (const [index, id] of ids.entries()) {
        const deleted = await deleteOneProject(id);
        if (!deleted.ok) return deleted;
        onProgress?.(index + 1, ids.length);
      }
      return storeSucceeded;
    },

    saveThumbnail: (projectId, jpeg) =>
      database.run(['projects', 'thumbnails'], 'readwrite', async (tx) => {
        const stored = await readProjectOrAbort(tx, projectId);
        await tx.putAt('thumbnails', projectId, jpeg);
        if (stored.thumbnailKey !== THUMBNAIL_MARKER) await tx.put('projects', { ...stored, thumbnailKey: THUMBNAIL_MARKER }); // a new picture does not reorder the list
      }),

    async loadThumbnail(projectId) {
      const found = await database.run(['thumbnails'], 'readonly', (tx) => tx.get('thumbnails', projectId));
      return found.ok ? (found.value ?? null) : null;
    },

    async readBlob(projectId, key) {
      try {
        return await blobs.get(projectId, key);
      } catch {
        return null;
      }
    },

    writeBlob: (projectId, key, blob) => blobs.put(projectId, key, blob),
  };
}

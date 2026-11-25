import type { NewProjectInput, ProjectStore } from '../ProjectStore';
import { EDITED_MODEL_PREFIX, MODEL_BLOB_KEY, THUMBNAIL_MARKER } from '../records/blobKeys';
import { isRawRecord } from '../records/fieldReaders';
import { SCHEMA_TOO_OLD_MESSAGE, isTooOldProjectRecord, migrateProjectRecord } from '../records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION, normalizeProjectName, summarizeProject, type ProjectRecord, type ProjectSummary } from '../records/projectRecords';
import { StoreAbort, storeFailure } from '../storeError';
import { readProjectOrAbort, storeSucceeded, timestampOf, type StoreContext } from './storeContext';

type ProjectMethods = Pick<
  ProjectStore,
  'listProjects' | 'createProject' | 'loadProject' | 'saveProject' | 'replaceProjectModel' | 'renameProject' | 'deleteProjects' | 'saveThumbnail' | 'loadThumbnail' | 'readBlob' | 'writeBlob' | 'deleteBlob'
>;

const badNameFailure = () => storeFailure('corrupt', 'A project name needs 1 to 120 characters.');

/** A list row for a record of an older version: what can be read of it, with the reason it cannot be opened (textures R22). */
function summarizeUnreadable(raw: unknown): ProjectSummary | null {
  if (!isRawRecord(raw) || typeof raw['id'] !== 'string') return null;
  const mesh = raw['mesh'];
  const triangles = isRawRecord(mesh) ? mesh['triangleCount'] : undefined;
  return {
    id: raw['id'],
    name: typeof raw['name'] === 'string' && raw['name'].trim() !== '' ? raw['name'] : 'Untitled project',
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : '',
    triangleCount: typeof triangles === 'number' ? triangles : 0,
    unreadable: SCHEMA_TOO_OLD_MESSAGE,
  };
}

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
        else if (isTooOldProjectRecord(raw)) {
          const row = summarizeUnreadable(raw);
          if (row) summaries.push(row);
        }
      }
      return { ok: true, value: summaries };
    },

    async createProject(input: NewProjectInput) {
      const name = normalizeProjectName(input.name);
      if (name === null) return badNameFailure();
      const id = context.newId();
      const stamp = timestampOf(context);
      const record: ProjectRecord = {
        schemaVersion: PROJECT_SCHEMA_VERSION,
        id,
        name,
        createdAt: stamp,
        updatedAt: stamp,
        mesh: input.mesh,
        modelBlobKey: MODEL_BLOB_KEY,
        pictures: [],
        slots: [],
        generate: input.generate,
        setIds: [],
      };
      // File first, record last: a project is listed only once everything it points to is stored.
      const written = await blobs.put(id, MODEL_BLOB_KEY, input.model);
      if (!written.ok) {
        await blobs.deleteProject(id);
        return written;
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
          schemaVersion: PROJECT_SCHEMA_VERSION,
          setIds: stored.setIds,
          // The model and its mesh record belong to the store (`replaceProjectModel`), and so do the pictures and slots, like the set ids.
          modelBlobKey: stored.modelBlobKey,
          mesh: stored.mesh,
          pictures: stored.pictures,
          slots: stored.slots,
          updatedAt: timestampOf(context),
        };
        if (stored.normalRecipes === undefined) delete next.normalRecipes; // normal-reauthor R19: the recipes belong to the store, like the pictures they edit
        else next.normalRecipes = stored.normalRecipes;
        if (stored.thumbnailKey === undefined) delete next.thumbnailKey;
        else next.thumbnailKey = stored.thumbnailKey;
        if (stored.originalModelBlobKey === undefined) delete next.originalModelBlobKey;
        else next.originalModelBlobKey = stored.originalModelBlobKey;
        await tx.put('projects', next);
      }),

    async replaceProjectModel(id, model) {
      let replacedKey = '';
      let originalKey: string | undefined;
      let removedLabelsKey: string | undefined;
      let removedBaseKeys: string[] = [];
      const updated = await database.run(['projects'], 'readwrite', async (tx) => {
        const stored = await readProjectOrAbort(tx, id);
        replacedKey = stored.modelBlobKey;
        originalKey = model.originalModelBlobKey === undefined ? stored.originalModelBlobKey : (model.originalModelBlobKey ?? undefined);
        if (model.slots !== 'keep') removedLabelsKey = stored.masks?.labelsBlobKey; // mask-mode R26: new UVs make the masks record meaningless
        if (model.slots !== 'keep') removedBaseKeys = (stored.normalRecipes ?? []).map((recipe) => recipe.baseBlobKey); // normal-reauthor R18: the seams belong to the old layout
        const next: ProjectRecord = {
          ...stored,
          modelBlobKey: model.modelBlobKey,
          mesh: model.mesh,
          slots: model.slots === 'keep' ? stored.slots : [], // the pictures were made for the old UVs (textures R19); they stay as Previously generated
          updatedAt: timestampOf(context),
        };
        if (originalKey === undefined) delete next.originalModelBlobKey;
        else next.originalModelBlobKey = originalKey;
        if (model.slots !== 'keep') {
          delete next.masks;
          delete next.normalRecipes;
        }
        await tx.put('projects', next);
      });
      if (!updated.ok) return updated;
      if (removedLabelsKey !== undefined) await blobs.delete(id, removedLabelsKey); // best effort, like the replaced model file
      for (const baseKey of removedBaseKeys) await blobs.delete(id, baseKey);
      const restoring = model.originalModelBlobKey === null;
      const deletable = replacedKey !== model.modelBlobKey && replacedKey !== originalKey && (restoring || replacedKey.startsWith(EDITED_MODEL_PREFIX));
      if (deletable) await blobs.delete(id, replacedKey); // best effort: a file left behind is only wasted space
      return updated;
    },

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

    deleteBlob: (projectId, key) => blobs.delete(projectId, key),
  };
}

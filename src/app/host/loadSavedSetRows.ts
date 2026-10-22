import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';

export type SavedSetRow = { ok: true; set: SavedSetRecord } | { ok: false; setId: string; message: string };

// Mode R31: the project's sets, each loaded; a set that cannot be read is a row with its message. Newest first, unreadable ones last.
export async function loadSavedSetRows(store: Pick<ProjectStore, 'loadProject' | 'loadSet'>, projectId: string): Promise<SavedSetRow[]> {
  const project = await store.loadProject(projectId);
  if (!project.ok) return [];
  const rows = await Promise.all(
    project.value.setIds.map(async (setId): Promise<SavedSetRow> => {
      const loaded = await store.loadSet(setId);
      return loaded.ok ? { ok: true, set: loaded.value } : { ok: false, setId, message: loaded.error.message };
    }),
  );
  const readable = rows.flatMap((row) => (row.ok ? [row] : []));
  const unreadable = rows.filter((row) => !row.ok);
  readable.sort((a, b) => b.set.createdAt.localeCompare(a.set.createdAt));
  return [...readable, ...unreadable];
}

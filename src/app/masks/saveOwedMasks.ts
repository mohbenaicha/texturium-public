import type { MapName } from '../../materialMasks';
import type { ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { ownedWriterDeps, type MasksControllerPorts } from './masksControllerParts';
import { writeOwnedPictures, type OwnedMaps } from './ownedPictureWriter';

/** What one save took from the ledger: the pictures to write and whether the record changed. */
export interface OwedWritesSnapshot {
  maps: readonly MapName[];
  record: boolean;
}

export interface OwedWrites {
  /** An edit the record took, with the maps it changed (none: the record only). */
  markEdit(maps: readonly MapName[]): void;
  /** What is owed, cleared before the write so an edit made during it is flagged again; `putBack` restores it after a failed write. */
  take(): OwedWritesSnapshot & { putBack(): void };
  clear(): void;
}

/** Mask-bake-session R11: the ledger of what the next save owes. */
export function createOwedWrites(): OwedWrites {
  const changedMaps = new Set<MapName>();
  let recordChanged = false;

  const clear = (): void => {
    changedMaps.clear();
    recordChanged = false;
  };

  return {
    markEdit(maps) {
      for (const which of maps) changedMaps.add(which);
      recordChanged = true;
    },
    take() {
      const taken = { maps: [...changedMaps], record: recordChanged };
      clear();
      return {
        ...taken,
        putBack() {
          for (const which of taken.maps) changedMaps.add(which);
          recordChanged = recordChanged || taken.record;
        },
      };
    },
    clear,
  };
}

export type SaveOwedOutcome = 'failed' | 'nothing' | { rough: string | null; metal: string | null };

/**
 * Mask-bake-session R11: writes the owed pictures (and, at a flush point, any picture gone from the project) and then the record. `latest` is read after the picture write;
 * null means the record being saved has ended, so no record is written. 'nothing': no record was written and nothing is left unsaved.
 */
export async function saveOwedMasks(
  ports: MasksControllerPorts,
  { record, maps }: { record: ProjectMasksRecord; maps: OwnedMaps },
  owed: OwedWritesSnapshot,
  atFlush: boolean,
  latest: () => ProjectMasksRecord | null,
): Promise<SaveOwedOutcome> {
  const written = await writeOwnedPictures(ownedWriterDeps(ports), { setId: record.setId, ids: { rough: record.roughPictureId, metal: record.metalPictureId }, maps, applyTo: 'empty', only: owed.maps, recreateMissing: atFlush });
  if (!written.ok) return 'failed';
  const current = latest();
  if (current === null) return 'nothing';
  const idsMoved = written.value.rough !== record.roughPictureId || written.value.metal !== record.metalPictureId;
  if (owed.maps.length === 0 && !owed.record && !idsMoved) return 'nothing'; // R11: a flush that found both pictures current writes nothing
  const next: ProjectMasksRecord = { ...current, roughPictureId: written.value.rough, metalPictureId: written.value.metal };
  const saved = await ports.store.saveMasks(ports.projectId, next);
  if (!saved.ok) return 'failed';
  return { rough: next.roughPictureId, metal: next.metalPictureId };
}

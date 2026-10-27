import { useCallback, useRef, useState } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { PictureChannel, PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import type { ModelMaterialRecord } from '../../viewport';
import { validSlots } from './describePictures';

const slotKey = (slot: Pick<SlotRecord, 'materialIndex' | 'channel'>): string => `${slot.materialIndex}:${slot.channel}`;

interface PictureActionsOptions {
  store: Pick<ProjectStore, 'applyPicture' | 'clearSlots' | 'deletePictures'>;
  projectId: string;
  materials: readonly ModelMaterialRecord[] | null; // null: no model is shown
  pictures: readonly PictureRecord[];
  slots: readonly SlotRecord[];
  lockReason: string | null; // why nothing may change now (textures R18), or null
  refresh: () => Promise<void>; // re-reads the pictures and slots after a change
}

export interface PictureActions {
  apply(pictureId: string): Promise<void>;
  applyOriginal(materialIndex: number, channel: PictureChannel): Promise<void>;
  takeOff(pictureId: string): Promise<void>;
  takeOffAll(): Promise<void>;
  deleteOne(pictureId: string): Promise<void>;
  deleteMany(pictureIds: string[]): Promise<void>;
  busy: boolean;
  message: string | null; // what the last change reported; cleared when the next one starts
  disabledReason: string | null;
}

/**
 * Textures R7, R9-R11, R18: the changes the Materials tab makes to the project's pictures and slots. One at a time; each is one store call
 * followed by a record refresh (the viewport follows the record, so nothing here touches it).
 */
export function usePictureActions({ store, projectId, materials, pictures, slots, lockReason, refresh }: PictureActionsOptions): PictureActions {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (change: () => Promise<string | null>): Promise<void> => {
      if (lockReason !== null || running.current) return;
      running.current = true;
      setBusy(true);
      setMessage(null);
      try {
        const problem = await change();
        await refresh(); // also after a partial failure, so the list shows what is left
        if (problem !== null) setMessage(problem);
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [lockReason, refresh],
  );

  const problemOf = (result: { ok: true } | { ok: false; error: { message: string } }): string | null => (result.ok ? null : result.error.message);

  // Textures R17: the slots the model does not have (another material name, no such material, no such picture) go the next time slots are written.
  const dropInvalidSlots = useCallback(async (): Promise<string | null> => {
    if (materials === null) return null;
    const valid = new Set(validSlots({ pictures, slots }, materials).map(slotKey));
    const invalid = slots.filter((slot) => !valid.has(slotKey(slot)));
    if (invalid.length === 0) return null;
    return problemOf(await store.clearSlots(projectId, { slots: invalid.map((slot) => ({ materialIndex: slot.materialIndex, channel: slot.channel })) }));
  }, [materials, pictures, slots, store, projectId]);

  const apply = useCallback(
    (pictureId: string) =>
      materials === null
        ? Promise.resolve()
        : run(async () => (await dropInvalidSlots()) ?? problemOf(await store.applyPicture(projectId, pictureId, materials.map((material) => ({ materialIndex: material.index, materialName: material.name }))))),
    [materials, run, store, projectId, dropInvalidSlots],
  );
  const applyOriginal = useCallback(
    (materialIndex: number, channel: PictureChannel) =>
      run(async () => (await dropInvalidSlots()) ?? problemOf(await store.clearSlots(projectId, { slots: [{ materialIndex, channel }] }))),
    [run, store, projectId, dropInvalidSlots],
  );
  const takeOff = useCallback((pictureId: string) => run(async () => problemOf(await store.clearSlots(projectId, { pictureIds: [pictureId] }))), [run, store, projectId]);
  const takeOffAll = useCallback(() => run(async () => problemOf(await store.clearSlots(projectId, 'all'))), [run, store, projectId]);
  const deleteMany = useCallback(
    (pictureIds: string[]) =>
      run(async () => {
        const result = await store.deletePictures(projectId, pictureIds);
        if (result.ok) return null;
        return `Deleted ${result.deleted} of ${pictureIds.length}. ${result.error.message}`;
      }),
    [run, store, projectId],
  );
  const deleteOne = useCallback((pictureId: string) => deleteMany([pictureId]), [deleteMany]);

  return { apply, applyOriginal, takeOff, takeOffAll, deleteOne, deleteMany, busy, message, disabledReason: lockReason };
}

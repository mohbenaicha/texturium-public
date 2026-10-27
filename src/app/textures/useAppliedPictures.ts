import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import type { ModelMaterialRecord, Viewport } from '../../viewport';
import { validSlots } from './describePictures';

type AppliedViewport = Pick<Viewport, 'setMaterialPicture'>;

interface Options {
  store: Pick<ProjectStore, 'readBlob'>;
  projectId: string;
  project: { pictures: readonly PictureRecord[]; slots: readonly SlotRecord[] } | null;
  materials: readonly ModelMaterialRecord[] | null;
  modelKey: number;
  viewport: AppliedViewport | null;
  decodeImage?: (blob: Blob) => Promise<ImageBitmap>; // pictures are data: no colour conversion
}

const decodeExact = (blob: Blob): Promise<ImageBitmap> => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const slotKey = (slot: Pick<SlotRecord, 'materialIndex' | 'channel'>): string => `${slot.materialIndex}:${slot.channel}`;

/**
 * Textures R12, R13, R20: lays the project's slot pictures over the shown model and keeps them in step with the record.
 * Reads and decodes a picture only when a slot needs it, once however many slots show it; a slot whose picture cannot be
 * read keeps the file's own map and is reported in `unreadable`.
 */
export function useAppliedPictures({ store, projectId, project, materials, modelKey, viewport, decodeImage = decodeExact }: Options): { unreadable: ReadonlySet<string> } {
  const [unreadable, setUnreadable] = useState<ReadonlySet<string>>(new Set());
  const applied = useRef(new Map<string, string>()); // slot key -> picture id now shown by the viewport
  const bitmaps = useRef(new Map<string, ImageBitmap>()); // picture id -> the bitmap the viewport holds for it
  const appliedModel = useRef(modelKey);
  const run = useRef(0);

  const pictures = project?.pictures;
  const slots = project?.slots;
  const desired = useMemo(() => (pictures && slots && materials ? validSlots({ pictures, slots }, materials) : []), [pictures, slots, materials]);
  const signature = desired.map((slot) => `${slotKey(slot)}=${slot.pictureId}`).join('|');
  const pictureById = useMemo(() => new Map((pictures ?? []).map((picture) => [picture.id, picture])), [pictures]);

  useEffect(() => {
    if (viewport === null || materials === null) return;
    const mine = ++run.current;
    if (appliedModel.current !== modelKey) {
      appliedModel.current = modelKey; // a new model has none of the old model's pictures
      applied.current.clear();
      bitmaps.current.clear();
    }
    const wanted = new Map(desired.map((slot) => [slotKey(slot), slot]));
    const changed = desired.filter((slot) => applied.current.get(slotKey(slot)) !== slot.pictureId);
    const needed = [...new Set(changed.map((slot) => slot.pictureId))].filter((id) => !bitmaps.current.has(id));

    const read = async (id: string): Promise<ImageBitmap | null> => {
      const picture = pictureById.get(id);
      if (!picture) return null;
      try {
        const blob = await store.readBlob(projectId, picture.blobKey);
        return blob === null ? null : await decodeImage(blob);
      } catch {
        return null;
      }
    };

    void (async () => {
      const decoded = await Promise.all(needed.map(async (id) => [id, await read(id)] as const));
      if (mine !== run.current) {
        for (const [, bitmap] of decoded) bitmap?.close(); // a newer record superseded this one while it was being read
        return;
      }
      const failed = new Set<string>();
      for (const [id, bitmap] of decoded) {
        if (bitmap) bitmaps.current.set(id, bitmap);
        else failed.add(id);
      }
      for (const key of [...applied.current.keys()]) {
        if (wanted.has(key)) continue;
        const [materialIndex, channel] = key.split(':') as [string, SlotRecord['channel']];
        viewport.setMaterialPicture(Number(materialIndex), channel, null);
        applied.current.delete(key);
      }
      for (const slot of changed) {
        const key = slotKey(slot);
        const bitmap = bitmaps.current.get(slot.pictureId);
        if (bitmap === undefined) {
          if (applied.current.delete(key)) viewport.setMaterialPicture(slot.materialIndex, slot.channel, null); // it shows the file's own map instead
          continue;
        }
        viewport.setMaterialPicture(slot.materialIndex, slot.channel, { id: slot.pictureId, bitmap });
        applied.current.set(key, slot.pictureId);
      }
      const inUse = new Set(applied.current.values());
      for (const id of [...bitmaps.current.keys()]) if (!inUse.has(id)) bitmaps.current.delete(id); // the viewport closed it with its last slot
      setUnreadable((previous) => (previous.size === failed.size && [...failed].every((id) => previous.has(id)) ? previous : failed));
    })();
    return () => {
      run.current += 1; // leaving, or a newer run: anything still being read is dropped
    };
    // desired is derived from the record: it changes exactly when `signature` does (or the model does)
  }, [signature, modelKey, viewport, store, projectId, decodeImage]);

  return { unreadable };
}

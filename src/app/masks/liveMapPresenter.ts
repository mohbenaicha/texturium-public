import type { MapName, PixelImage } from '../../materialMasks';
import type { Viewport } from '../../viewport';
import type { ChangedRects } from './MasksController';
import type { OwnedMaps } from './ownedPictureWriter';

interface PresenterDeps {
  viewport: Pick<Viewport, 'setMaterialPicture' | 'replacePictureBitmap' | 'patchPictureRects'>;
  makeBitmap(map: PixelImage): Promise<ImageBitmap>;
}

interface SlotRef {
  channel: string;
  materialIndex: number;
  pictureId: string;
}

export interface LiveShow {
  maps: OwnedMaps;
  changed: readonly MapName[]; // only these are turned into bitmaps and shown
  rects?: ChangedRects; // a changed map with an entry differs from the map before only inside these rectangles (R10)
  ids: { rough: string | null; metal: string | null }; // the record's picture ids
  slotsOf(): readonly SlotRef[]; // the project's slots now
}

/**
 * Mask-bake-session R10: shows a finished map on the model through one texture under the stable id `<picture id>:live`. The first result of a map (or the first after the
 * slot was changed in the Materials tab) is shown with `setMaterialPicture`; each later one replaces that texture's pixels with `replacePictureBitmap`. Results show in the order
 * the edits were made, per map: one older than a result already shown for the same map is dropped, and a result of one map never drops one of the other.
 */
export function createLiveMapPresenter({ viewport, makeBitmap }: PresenterDeps): { show(request: LiveShow): void } {
  const requested: Record<MapName, number> = { rough: 0, metal: 0 };
  const shown: Record<MapName, number> = { rough: 0, metal: 0 };

  const present = async (channel: MapName, id: string, mine: number, map: PixelImage, slotsOf: () => readonly SlotRef[]): Promise<void> => {
    const bitmap = await makeBitmap(map);
    if (mine < shown[channel]) {
      bitmap.close(); // a newer result of this map is already on the model
      return;
    }
    shown[channel] = mine;
    const liveId = `${id}:live`;
    const replaced = viewport.replacePictureBitmap(liveId, bitmap);
    const holders = slotsOf().filter((slot) => slot.channel === channel && slot.pictureId === id);
    if (replaced) {
      // a slot the picture was applied to since: it takes the live texture too (a slot already on it is left as it is)
      for (const slot of holders) viewport.setMaterialPicture(slot.materialIndex, channel, { id: liveId, bitmap });
      return;
    }
    if (holders.length === 0) {
      bitmap.close();
      return;
    }
    for (const slot of holders) viewport.setMaterialPicture(slot.materialIndex, channel, { id: liveId, bitmap });
  };

  const holderKey: Record<MapName, string> = { rough: '', metal: '' }; // the slots the live texture was last shown or patched for

  return {
    show({ maps, changed, rects = {}, ids, slotsOf }) {
      for (const channel of changed) {
        const id = ids[channel];
        if (id === null || !slotsOf().some((slot) => slot.channel === channel && slot.pictureId === id)) continue;
        requested[channel] += 1;
        const mine = requested[channel];
        const key = slotsOf().filter((slot) => slot.channel === channel && slot.pictureId === id).map((slot) => slot.materialIndex).join(',');
        const sparse = rects[channel];
        // R10: when the previous result of this map is the one on the model, its new pixels are only the rectangles; else (or when the patch cannot be made) the whole map is shown
        if (sparse !== undefined && shown[channel] === mine - 1 && holderKey[channel] === `${id}|${key}` && viewport.patchPictureRects(`${id}:live`, maps[channel].width, sparse)) {
          shown[channel] = mine;
          continue;
        }
        holderKey[channel] = `${id}|${key}`;
        present(channel, id, mine, maps[channel], slotsOf).catch(() => undefined); // the model keeps what it shows
      }
    },
  };
}

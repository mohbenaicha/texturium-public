import { useEffect, useRef, useState } from 'react';
import type { CameraRecord } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { LAYER_PICTURE_PX, renderLayerPicture } from './renderLayerPicture';

const CORE_LAYERS = 6;

export interface LayerPictureDeps {
  readBlob: (projectId: string, key: string) => Promise<Blob | null>;
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  paintPicture: (bitmap: ImageBitmap, camera: Pick<CameraRecord, 'cropRect' | 'trimRect'>, sizePx: number) => Promise<Blob>;
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
}

export interface LoadedLayerPictures {
  urls: (string | null)[]; // by layer; null: that layer has no image or its file could not be read
  release(): void; // revokes every url
}

export const createLayerPictureDeps = (store: Pick<ProjectStore, 'readBlob'>): LayerPictureDeps => ({
  readBlob: (projectId, key) => store.readBlob(projectId, key),
  decodeImage: (blob) => createImageBitmap(blob),
  paintPicture: renderLayerPicture,
  createUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
});

// Mode R4: one small picture per core layer that has an image, made once when a set opens. Each returned image is read and decoded once,
// its layers' pictures are painted, and it is closed again at once, so nothing large stays in memory.
export async function loadLayerPictures(projectId: string, set: SavedSetRecord, deps: LayerPictureDeps): Promise<LoadedLayerPictures> {
  const urls: (string | null)[] = new Array<string | null>(CORE_LAYERS).fill(null);
  const core = set.cameras.filter((camera) => camera.role === 'core' && camera.layerIndex !== undefined && camera.imageIndex !== null);
  const imageIndexes = [...new Set(core.map((camera) => camera.imageIndex as number))];
  for (const imageIndex of imageIndexes) {
    const record = set.images[imageIndex];
    const blob = record ? await deps.readBlob(projectId, record.blobKey) : null;
    if (blob === null) continue;
    let bitmap: ImageBitmap;
    try {
      bitmap = await deps.decodeImage(blob);
    } catch {
      continue;
    }
    try {
      for (const camera of core.filter((candidate) => candidate.imageIndex === imageIndex)) {
        urls[camera.layerIndex as number] = deps.createUrl(await deps.paintPicture(bitmap, camera, LAYER_PICTURE_PX));
      }
    } finally {
      bitmap.close();
    }
  }
  return { urls, release: () => urls.forEach((url) => url !== null && deps.revokeUrl(url)) };
}

// Mode R4: the picture urls of the open set by layer; `[]` while none are ready or no set is open. They are revoked when the set closes,
// the project changes or the view unmounts (also when that happens while they are still being made).
export function useLayerPictures(projectId: string, set: SavedSetRecord | null, deps: LayerPictureDeps): (string | null)[] {
  const [loaded, setLoaded] = useState<{ setId: string; urls: (string | null)[] } | null>(null);
  const latestDeps = useRef(deps);
  latestDeps.current = deps;
  const setId = set?.id ?? null;
  useEffect(() => {
    if (set === null) return;
    let cancelled = false;
    let release: (() => void) | undefined;
    void loadLayerPictures(projectId, set, latestDeps.current).then((pictures) => {
      if (cancelled) pictures.release();
      else {
        release = pictures.release;
        setLoaded({ setId: set.id, urls: pictures.urls });
      }
    });
    return () => {
      cancelled = true;
      release?.();
      setLoaded(null);
    };
    // the set record of one open set does not change; its id and the project are what decide
  }, [projectId, setId]);
  return loaded !== null && loaded.setId === setId ? loaded.urls : [];
}

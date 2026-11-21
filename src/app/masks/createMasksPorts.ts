import { albedoToGrey, createWorkerEmbedder, startMaskJob, type Component, type PixelImage } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../materialMasks/table/loadMaterialVectors';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import { startMaskMatching } from '../generate/startMaskMatching';
import { encodeGreyPng, readGreyBytes } from './greyPng';
import type { MasksControllerPorts } from './MasksController';

interface PortsOptions {
  store: ProjectStore;
  projectId: string;
  materials(): readonly PictureTarget[];
}

/** The albedo picture as grey bytes at `size` x `size` (the labels' size), for the Colour mixin; null when it cannot be read. */
async function loadAlbedoGrey(store: ProjectStore, projectId: string, pictureId: string, size: number): Promise<PixelImage | null> {
  try {
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) return null;
    const picture = loaded.value.pictures.find((candidate) => candidate.id === pictureId);
    const blob = picture === undefined ? null : await store.readBlob(projectId, picture.blobKey);
    if (blob === null) return null;
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
    try {
      const canvas = new OffscreenCanvas(size, size);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context === null) return null;
      context.drawImage(bitmap, 0, 0);
      const rgba = context.getImageData(0, 0, size, size);
      return albedoToGrey({ width: size, height: size, channels: 4, data: new Uint8Array(rgba.data.buffer, rgba.data.byteOffset, rgba.data.byteLength) });
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

/** The real ports of the masks controller: the bake runs in the mask worker, the matches use the shipped table, the PNGs go through a canvas. */
export function createMasksPorts({ store, projectId, materials }: PortsOptions): MasksControllerPorts {
  const embedder = createWorkerEmbedder();
  return {
    store,
    projectId,
    materials,
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    loadTable: loadBaseMaterials,
    matchNow: (components: readonly Component[]) => startMaskMatching(components, { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors, embedder }).done,
    bake: ({ labels, record, grey, edges }) => startMaskJob('bake', { labels, record, ...(grey === undefined ? {} : { grey }), edges }),
    encodeGrey: encodeGreyPng,
    decodeLabels: async (blob) => (await readGreyBytes(blob))?.bytes ?? null,
    loadGrey: (pictureId, size) => loadAlbedoGrey(store, projectId, pictureId, size),
  };
}

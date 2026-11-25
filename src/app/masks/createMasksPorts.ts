import { albedoToGrey, createWorkerEmbedder, startMaskJob, type BakedMaps, type Component, type PixelImage } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../materialMasks/table/loadMaterialVectors';
import type { UvMesh } from '../../generation/normal/uprightTypes';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import { rasterizeIslandCoverage } from '../../uvCoverage/rasterizeIslandCoverage';
import { startMaskMatching } from '../generate/startMaskMatching';
import { encodeGreyPng, readGreyBytes } from './greyPng';
import type { MasksControllerPorts } from './MasksController';

interface PortsOptions {
  store: ProjectStore;
  projectId: string;
  materials(): readonly PictureTarget[];
  readMesh(): UvMesh | null; // the shown model's positions, uvs and triangles; null when it has no UV layout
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

/** One owned picture as grey bytes at `size` x `size`; null when the picture or its file is gone or has another size. */
async function loadOwnedGrey(store: ProjectStore, projectId: string, pictures: readonly { id: string; blobKey: string }[], id: string | null, size: number): Promise<PixelImage | null> {
  const picture = id === null ? undefined : pictures.find((candidate) => candidate.id === id);
  if (picture === undefined) return null;
  const blob = await store.readBlob(projectId, picture.blobKey);
  const grey = blob === null ? null : await readGreyBytes(blob, size);
  return grey === null ? null : { width: size, height: size, channels: 1, data: grey.bytes };
}

/** The record's two owned pictures as stored (mask-mode R14); null unless both can be read, so a half-known start is never used. */
async function loadOwnedMaps(store: ProjectStore, projectId: string, ids: { rough: string | null; metal: string | null }, size: number): Promise<BakedMaps | null> {
  try {
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) return null;
    const [rough, metal] = await Promise.all([loadOwnedGrey(store, projectId, loaded.value.pictures, ids.rough, size), loadOwnedGrey(store, projectId, loaded.value.pictures, ids.metal, size)]);
    return rough === null || metal === null ? null : { rough, metal };
  } catch {
    return null;
  }
}

/** The real ports of the masks controller: the bake runs in the mask worker, the matches use the shipped table, the PNGs go through a canvas. */
export function createMasksPorts({ store, projectId, materials, readMesh }: PortsOptions): MasksControllerPorts {
  const embedder = createWorkerEmbedder();
  return {
    store,
    projectId,
    materials,
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    loadTable: loadBaseMaterials,
    matchNow: (components: readonly Component[]) => startMaskMatching(components, { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors, embedder }).done,
    bake: ({ labels, record, grey, edges, base, keep, coverage }) => startMaskJob('bake', { labels, record, ...(grey === undefined ? {} : { grey }), edges, ...(base === undefined ? {} : { base }), ...(keep === undefined ? {} : { keep }), ...(coverage === undefined ? {} : { coverage }) }),
    islandCoverage: (size) => {
      const mesh = readMesh();
      return mesh === null ? null : rasterizeIslandCoverage(mesh, size);
    },
    encodeGrey: encodeGreyPng,
    decodeLabels: async (blob) => (await readGreyBytes(blob))?.bytes ?? null,
    loadOwnedMaps: (ids, size) => loadOwnedMaps(store, projectId, ids, size),
    loadGrey: (pictureId, size) => (pictureId === null ? Promise.resolve(null) : loadAlbedoGrey(store, projectId, pictureId, size)),
  };
}

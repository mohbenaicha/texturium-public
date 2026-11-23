import type { BufferGeometry } from 'three';
import { buildHiddenTexelMask } from '../../hiddenMarks';
import type { ExistingLabelsInput } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ModelAsset } from '../../viewport';
import { readGreyBytes } from '../masks/greyPng';
import { createImageReaders } from '../textures/modelImageReaders';
import { ownImagesOf } from '../textures/modelImageReaders';
import { readImageInForce, type DecodedImage, type ImageChannel } from '../textures/imagesInForce';
import { buildAlbedoStart, type StartImage } from './buildAlbedoStart';
import { readModelUvLayout, type ModelUvLayout } from './readModelUvLayout';

export interface StartReaders {
  readAlbedoStart(sizePx: number): Promise<StartImage | null>; // the albedo in force on every material at the set's bake size, or null when no material has one (engine R56)
  readStartMaps(size: number): Promise<{ rough: GreyPicture; metal: GreyPicture }>; // the rough and metal images in force, at `size` (mask-mode R14)
  hiddenTexelsFor(size: number): Uint8Array | null; // 1 under a hidden triangle and no visible one; null when nothing is hidden (mesh edit R30)
  readExistingLabels(): Promise<ExistingLabelsInput | null>; // the project's existing masks for the Existing masks view (engine R57)
}

export interface GreyPicture {
  width: number;
  height: number;
  channels: 1;
  data: Uint8Array;
}

interface StartReaderOptions {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob'>;
  projectId: string;
  asset: () => Pick<ModelAsset, 'meshes' | 'sourceMaterials' | 'materials' | 'textures'> | undefined; // the shown model, asked on each read
  decode?: (blob: Blob) => Promise<DecodedImage>; // the picture decoder (the browser's by default; tests give their own)
}

type MaterialWithFactors = { roughness?: number; metalness?: number };
/**
 * Engine R56, mask-mode R14, mesh edit R30: the app's reads of what is already there when a set opens or a bake ends: the albedo start, the rough and
 * metal start maps, the hidden-texel mask and the existing masks. The model's UV layout is read on every call; every image read is
 * the image in force (textures R24, R25): the override picture, else the model's own image.
 */
export function createStartReaders({ store, projectId, asset, decode }: StartReaderOptions): StartReaders {
  // Read from the shown model on every call: mesh edit (hidden triangles), Generate UV and a model replace all change it while this reader lives.
  const layoutOf = (shown: NonNullable<ReturnType<StartReaderOptions['asset']>>): ModelUvLayout => readModelUvLayout(shown);

  async function imagesInForce(channel: ImageChannel, shown: NonNullable<ReturnType<StartReaderOptions['asset']>>) {
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok) return shown.materials.map(() => null);
    const project = loaded.value;
    const materials = ownImagesOf(shown.textures, shown.materials);
    const readers = createImageReaders({
      readPictureBlob: async (pictureId) => {
        const picture = project.pictures.find((candidate) => candidate.id === pictureId);
        return picture === undefined ? null : store.readBlob(projectId, picture.blobKey);
      },
      textures: shown.textures,
      ...(decode === undefined ? {} : { decode }),
    });
    return Promise.all(materials.map((material) => readImageInForce(project, materials, material.materialIndex, channel, readers)));
  }

  const grey = (rgba: Uint8ClampedArray, size: number): GreyPicture => {
    const data = new Uint8Array(size * size);
    for (let t = 0; t < data.length; t += 1) data[t] = rgba[t * 4]!;
    return { width: size, height: size, channels: 1, data };
  };

  async function readStartMap(channel: 'rough' | 'metal', size: number, shown: NonNullable<ReturnType<StartReaderOptions['asset']>>): Promise<GreyPicture> {
    const flat = shown.sourceMaterials.map((material) => {
      const factors = material as unknown as MaterialWithFactors;
      const value = Math.round(Math.min(Math.max((channel === 'rough' ? factors.roughness : factors.metalness) ?? (channel === 'rough' ? 1 : 0), 0), 1) * 255);
      return [value, value, value] as const;
    });
    const { geometry, materialOfTriangle } = layoutOf(shown);
    return grey(buildAlbedoStart({ geometry, materialOfTriangle, images: await imagesInForce(channel, shown), sizePx: size, flatColours: flat }), size);
  }

  return {
    async readAlbedoStart(sizePx) {
      const shown = asset();
      if (shown === undefined) return null;
      const images = await imagesInForce('albedo', shown);
      if (images.every((image) => image === null)) return null;
      const { geometry, materialOfTriangle } = layoutOf(shown);
      return { width: sizePx, height: sizePx, data: buildAlbedoStart({ geometry, materialOfTriangle, images, sizePx }) };
    },

    async readStartMaps(size) {
      const shown = asset();
      if (shown === undefined) throw new Error('No model is shown.');
      return { rough: await readStartMap('rough', size, shown), metal: await readStartMap('metal', size, shown) };
    },

    hiddenTexelsFor(size) {
      const shown = asset();
      if (shown === undefined) return null;
      const { geometry, hiddenFlags } = layoutOf(shown);
      return hiddenFlags === null ? null : buildHiddenTexelMask(geometry as BufferGeometry, hiddenFlags, size);
    },

    async readExistingLabels() {
      const loaded = await store.loadProject(projectId);
      const masks = loaded.ok ? loaded.value.masks : undefined;
      if (masks === undefined) return null;
      const blob = await store.readBlob(projectId, masks.labelsBlobKey);
      const bytes = blob === null ? null : (await readGreyBytes(blob))?.bytes;
      if (bytes === null || bytes === undefined) return null;
      return { labels: bytes, palette: masks.core.palette.map(({ label, hex }) => ({ label, hex })) };
    },
  };
}

import type { Texture } from 'three';
import { createEditSession } from '../../src/meshEdit/view/editCommands';
import { exportSceneGlb } from '../../src/viewport/exportSceneGlb';
import { loadModelAsset } from '../../src/viewport/loadModelAsset';
import { readSourceImages } from '../../src/viewport/sourceImages';
import { buildTexturedQuadGlb } from '../viewport/glbBuilder';

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice());
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function describeImages(glb: ArrayBuffer): Promise<{ mimeType: string; length: number; hash: string }[]> {
  const images = [...readSourceImages(glb).values()];
  return Promise.all(images.map(async (image) => ({ mimeType: image.mimeType, length: image.bytes.length, hash: await digest(image.bytes) })));
}

// A picture of a given size with enough variation that it does not compress to nothing.
async function makePicture(size: number, seed: number, mimeType: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const x = (i / 4) % size;
    const y = Math.floor(i / 4 / size);
    image.data[i] = ((x * 255) / size + ((x * y + seed) % 17)) & 255;
    image.data[i + 1] = ((y * 255) / size + ((x ^ y) % 13)) & 255;
    image.data[i + 2] = (((x + y) * 127) / size + ((x * 7 + seed) % 11)) & 255;
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), mimeType));
  return new Uint8Array(await blob.arrayBuffer());
}

// What Apply does to the stored file, without the store: read it, hide the first element, build the edited scene, export it.
async function applyLike(source: ArrayBuffer, keepSourceImages: boolean, separateMetalRough = false): Promise<{ ms: number; exported: ArrayBuffer }> {
  const scratch = await loadModelAsset(source.slice(0), { includeHidden: true });
  if (!scratch.ok) throw new Error(scratch.error.message);
  if (separateMetalRough) {
    // a roughness map that is a different texture object from the metalness map (as a texture coordinate set other than 0 makes it)
    for (const material of scratch.value.sourceMaterials as unknown as { metalnessMap?: Texture; roughnessMap?: Texture }[]) {
      if (material.roughnessMap) material.roughnessMap = material.roughnessMap.clone();
    }
  }
  const created = createEditSession(scratch.value, { onChange: () => undefined });
  if (!created.ok) throw new Error('session refused');
  const edited = created.value.buildEditedScene(scratch.value);
  const started = performance.now();
  const result = await exportSceneGlb(edited, source, { keepSourceImages });
  const ms = performance.now() - started;
  scratch.value.dispose();
  if (!result.ok) throw new Error(result.error.message);
  return { ms, exported: result.value };
}

async function compare(source: ArrayBuffer, separateMetalRough = false): Promise<unknown> {
  const sourceImages = await describeImages(source);
  const kept = await applyLike(source, true, separateMetalRough);
  const reencoded = await applyLike(source, false, separateMetalRough);
  const reloaded = await loadModelAsset(kept.exported.slice(0), { includeHidden: true });
  const reloadedTextures = reloaded.ok ? reloaded.value.textures.map((texture) => `${texture.channel}:${texture.width}x${texture.height}`) : null;
  const originalAsset = await loadModelAsset(source.slice(0), { includeHidden: true });
  const originalTextures = originalAsset.ok ? originalAsset.value.textures.map((texture) => `${texture.channel}:${texture.width}x${texture.height}`) : null;
  if (reloaded.ok) reloaded.value.dispose();
  if (originalAsset.ok) originalAsset.value.dispose();
  return {
    sourceImages,
    keptImages: await describeImages(kept.exported),
    reencodedImages: await describeImages(reencoded.exported),
    keptMs: Math.round(kept.ms),
    reencodedMs: Math.round(reencoded.ms),
    keptBytes: kept.exported.byteLength,
    reencodedBytes: reencoded.exported.byteLength,
    reloadedTextures,
    originalTextures,
  };
}

Object.assign(window, {
  exportHarness: {
    async fixture(fileName: string) {
      return compare(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
    },
    async texturedQuad(size: number, mimeType: 'image/png' | 'image/jpeg' = 'image/png', separateMetalRough = false) {
      const glb = buildTexturedQuadGlb(await makePicture(size, 1, mimeType), await makePicture(size, 2, mimeType), mimeType);
      return compare(glb, separateMetalRough);
    },
  },
});

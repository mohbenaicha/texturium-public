import { DataTexture, DoubleSide, Mesh, MeshBasicMaterial, PerspectiveCamera, RGBAFormat, Scene, SRGBColorSpace, UnsignedByteType, WebGLRenderer, Color } from 'three';
import type { AtlasRecord, CameraRecord } from '../../src/projection/engine/capture/captureTypes';
import { ensureUvs } from '../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import { orthographicCameraFromRecord } from '../../src/projection/engine/rig/orthographicCameraFromRecord';
import { createSession } from '../../src/projection/engine/session/createSession';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';

const VIEW_PX = 640;
const BACKGROUND = 0x808080;
const THREE_QUARTER_AZIMUTHS_DEG = [45, 135, 225, 315];
const THREE_QUARTER_ELEVATION_DEG = 15;
const CORE_COUNT = 6;

export interface SavedImageBake {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  bakePngBase64?: string;
  viewPngBase64?: { name: string; pngBase64: string }[];
  fillStats?: unknown;
}

async function pixelsToPngBase64(pixels: Uint8ClampedArray, sizePx: number): Promise<string> {
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), sizePx, sizePx), 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

function base64ToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

// Renders the model unlit with the bake as its texture: the six core cameras of the set, then four 3/4 views. The bake rows run
// v = 0 first, the glTF order, so the texture is not flipped.
function renderTexturedViews(renderer: WebGLRenderer, model: LoadedModel, cameras: CameraRecord[], bake: Uint8ClampedArray, bakePx: number): { name: string; pngBase64: string }[] {
  const texture = new DataTexture(Uint8Array.from(bake), bakePx, bakePx, RGBAFormat, UnsignedByteType);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(new Mesh(model.geometry, new MeshBasicMaterial({ map: texture, side: DoubleSide })));
  renderer.setSize(VIEW_PX, VIEW_PX, false);
  const shoot = (camera: Parameters<WebGLRenderer['render']>[1], name: string): { name: string; pngBase64: string } => {
    renderer.render(scene, camera);
    return { name, pngBase64: renderer.domElement.toDataURL('image/png').split(',')[1]! };
  };
  const views = cameras.slice(0, CORE_COUNT).map((record) => shoot(orthographicCameraFromRecord(record), `core-${record.name.toLowerCase().replace(/\s+/g, '-')}`));
  const { center, radius } = model.bounds;
  for (const azimuth of THREE_QUARTER_AZIMUTHS_DEG) {
    const camera = new PerspectiveCamera(35, 1, radius * 0.1, radius * 10);
    const a = (azimuth * Math.PI) / 180;
    const e = (THREE_QUARTER_ELEVATION_DEG * Math.PI) / 180;
    camera.position.set(center.x + radius * 3.2 * Math.sin(a) * Math.cos(e), center.y + radius * 3.2 * Math.sin(e), center.z + radius * 3.2 * Math.cos(a) * Math.cos(e));
    camera.lookAt(center);
    views.push(shoot(camera, `three-quarter-${azimuth}`));
  }
  texture.dispose();
  return views;
}

// Manual: runs a returned image saved from a live run (research/live/<atlas>/runs/<run>/image.png) through the real projection session
// on the atlas records it was generated for, bakes it, and renders the model with that bake, so a person can judge how it reprojects.
export async function bakeSavedImage(fileName: string, set: { atlases: AtlasRecord[]; cameras: CameraRecord[] }, returnedPngBase64: string, bakePx: number): Promise<SavedImageBake> {
  const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code, errorMessage: loaded.error.message };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { ok: false, errorCode: unwrapped.error.code, errorMessage: unwrapped.error.message };
    model = unwrapped.value;
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), preserveDrawingBuffer: true });
  const bitmap = await createImageBitmap(base64ToBlob(returnedPngBase64));
  try {
    const opened = await createSession(renderer, model, { id: 'saved-image', atlases: set.atlases, cameras: set.cameras, layerValues: createDefaultLayerValues() }, bitmap, [], {});
    if (!opened.ok) return { ok: false, errorCode: opened.error.code, errorMessage: opened.error.message };
    const baked = await opened.value.bake({ sizePx: bakePx, fill: true });
    opened.value.dispose();
    if (!baked.ok) return { ok: false, errorCode: baked.error.code, errorMessage: baked.error.message };
    return {
      ok: true,
      bakePngBase64: await pixelsToPngBase64(baked.value.pixels, baked.value.sizePx),
      viewPngBase64: renderTexturedViews(renderer, model, set.cameras, baked.value.pixels, baked.value.sizePx),
      fillStats: baked.value.fillStats,
    };
  } finally {
    bitmap.close();
    renderer.dispose();
  }
}

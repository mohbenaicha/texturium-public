import { Mesh, MeshBasicMaterial, Scene, WebGLRenderer } from 'three';
import { chooseCameras, DEFAULT_SELECTION_OPTIONS, ensureUvs, loadModel } from '../../src/projection/engine/index';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';

export interface SnapshotLookSummary {
  ok: boolean;
  errorCode?: string;
  redPixels?: number; // pixels of the look's colour in the atlas captured with the look
  redPixelsGrey?: number; // the same count in the grey atlas
  backgroundPixel?: number[];
  sameLayout?: boolean; // the cameras and crop rects equal those of the grey atlas
  darkPixelsGrey?: number; // pixels darker than the background in the grey atlas
  darkPixelsWireframe?: number; // the same in the wireframe atlas: the lines
  wireframeSameLayout?: boolean;
  wireframeNonGreyPixels?: number;
  wireframeIgnoredWithLook?: boolean; // asked together with a look, the wireframe adds nothing
  events?: string[]; // enter and leave, in order, over the whole capture
  abortedCode?: string;
  abortedEvents?: string[];
}

async function decode(png: Blob): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

function countRed(pixels: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 200 && pixels[i + 1]! < 40 && pixels[i + 2]! < 40) count += 1;
  return count;
}

function countDarkerThanBackground(pixels: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! < 0x28) count += 1;
  return count;
}

function countNonGrey(pixels: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] !== pixels[i + 1] || pixels[i] !== pixels[i + 2]) count += 1;
  return count;
}

// Engine R10 (snapshot look and wireframe): the same cameras captured twice, grey and with a look that draws the model in red; checks the colours, the layout and the enter and leave calls, also on a cancel.
export async function snapshotLookFixture(fileName: string, atlasPx: number): Promise<SnapshotLookSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const withUvs = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!withUvs.ok) return { ok: false, errorCode: withUvs.error.code };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const material = new MeshBasicMaterial({ color: 0xff0000 });
  try {
    const chosen = chooseCameras(renderer, withUvs.value, DEFAULT_SELECTION_OPTIONS);
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const mesh = new Mesh(withUvs.value.geometry, material);
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);
    const events: string[] = [];
    const look = { scene, enter: () => { events.push('enter'); return () => events.push('leave'); } };

    const grey = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx);
    if (!grey.ok) return { ok: false, errorCode: grey.error.code };
    const viewport = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { look });
    if (!viewport.ok) return { ok: false, errorCode: viewport.error.code };
    const wireframe = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { wireframe: true });
    if (!wireframe.ok) return { ok: false, errorCode: wireframe.error.code };
    const both = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { look: { scene, enter: () => () => undefined }, wireframe: true });
    if (!both.ok) return { ok: false, errorCode: both.error.code };
    const greyPixels = await decode(grey.value.png);
    const viewportPixels = await decode(viewport.value.png);
    const wireframePixels = await decode(wireframe.value.png);
    const bothPixels = await decode(both.value.png);

    const controller = new AbortController();
    const abortedEvents: string[] = [];
    // The cancel arrives once the look is entered, before the first tile: the look must still be left.
    const abortedLook = { scene, enter: () => { abortedEvents.push('enter'); controller.abort(); return () => abortedEvents.push('leave'); } };
    const aborted = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, { signal: controller.signal }, { look: abortedLook });

    return {
      ok: true,
      redPixels: countRed(viewportPixels),
      redPixelsGrey: countRed(greyPixels),
      backgroundPixel: Array.from(viewportPixels.slice(0, 4)),
      sameLayout: JSON.stringify(viewport.value.cameras) === JSON.stringify(grey.value.cameras),
      darkPixelsGrey: countDarkerThanBackground(greyPixels),
      darkPixelsWireframe: countDarkerThanBackground(wireframePixels),
      wireframeSameLayout: JSON.stringify(wireframe.value.cameras) === JSON.stringify(grey.value.cameras),
      wireframeNonGreyPixels: countNonGrey(wireframePixels),
      wireframeIgnoredWithLook: countDarkerThanBackground(bothPixels) === 0 && countRed(bothPixels) === countRed(viewportPixels),
      events,
      abortedCode: aborted.ok ? 'none' : aborted.error.code,
      abortedEvents,
    };
  } finally {
    material.dispose();
    renderer.dispose();
  }
}

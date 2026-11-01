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
  depthNonGreyPixels?: number; // pixels of the depth atlas that are not grey (R=G=B)
  depthDarkest?: number; // the smallest and largest grey value among the depth atlas's pixels that differ from the background
  depthBrightest?: number;
  depthSameLayout?: boolean;
  depthWireframeDifferentPixels?: number; // pixels where the depth + wireframe atlas differs from the depth atlas: the lines
  depthIgnoredWithLook?: boolean; // asked together with a look, depth and wireframe add nothing
  borderGrey?: TileBorderStats; // the tile border on the grey, the wireframe and the look render (R10)
  borderWireframe?: TileBorderStats;
  borderViewport?: TileBorderStats;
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

export interface TileBorderStats {
  changedPixels: number; // pixels that differ between the atlas without and with the border
  changedInsideTiles: number; // of those, pixels inside a tile's content
  changedFarFromTiles: number; // of those, pixels more than one pixel away from every tile
  whiteMidEdges: number; // of the four edge midpoints just outside each tile, how many are white
  expectedMidEdges: number; // four per tile
  sameLayout: boolean;
}

// The tile rectangles in pixels come from the crop rects (fractions of the atlas).
function compareBorder(plain: Uint8ClampedArray, bordered: Uint8ClampedArray, plainCameras: unknown, borderedCameras: { cropRect: { x: number; y: number; w: number; h: number } }[], atlasPx: number): TileBorderStats {
  const tiles = borderedCameras.map(({ cropRect }) => ({ x: Math.round(cropRect.x * atlasPx), y: Math.round(cropRect.y * atlasPx), w: Math.round(cropRect.w * atlasPx), h: Math.round(cropRect.h * atlasPx) }));
  const distanceToTile = (x: number, y: number, tile: { x: number; y: number; w: number; h: number }): number => Math.max(tile.x - x, x - (tile.x + tile.w - 1), tile.y - y, y - (tile.y + tile.h - 1));
  let changedPixels = 0;
  let changedInsideTiles = 0;
  let changedFarFromTiles = 0;
  for (let y = 0; y < atlasPx; y += 1) {
    for (let x = 0; x < atlasPx; x += 1) {
      const offset = (y * atlasPx + x) * 4;
      if (plain[offset] === bordered[offset] && plain[offset + 1] === bordered[offset + 1] && plain[offset + 2] === bordered[offset + 2]) continue;
      changedPixels += 1;
      const nearest = Math.min(...tiles.map((tile) => distanceToTile(x, y, tile)));
      if (nearest <= 0) changedInsideTiles += 1;
      if (nearest > 1) changedFarFromTiles += 1;
    }
  }
  let whiteMidEdges = 0;
  for (const tile of tiles) {
    const midX = tile.x + Math.floor(tile.w / 2);
    const midY = tile.y + Math.floor(tile.h / 2);
    for (const [x, y] of [[tile.x - 1, midY], [tile.x + tile.w, midY], [midX, tile.y - 1], [midX, tile.y + tile.h]] as const) {
      const offset = (y * atlasPx + x) * 4;
      if (x >= 0 && y >= 0 && x < atlasPx && y < atlasPx && bordered[offset]! >= 250 && bordered[offset + 1]! >= 250 && bordered[offset + 2]! >= 250) whiteMidEdges += 1;
    }
  }
  return { changedPixels, changedInsideTiles, changedFarFromTiles, whiteMidEdges, expectedMidEdges: tiles.length * 4, sameLayout: JSON.stringify(plainCameras) === JSON.stringify(borderedCameras) };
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
    const depth = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { depth: true });
    if (!depth.ok) return { ok: false, errorCode: depth.error.code };
    const depthWireframe = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { depth: true, wireframe: true });
    if (!depthWireframe.ok) return { ok: false, errorCode: depthWireframe.error.code };
    const depthWithLook = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { look: { scene, enter: () => () => undefined }, depth: true, wireframe: true });
    if (!depthWithLook.ok) return { ok: false, errorCode: depthWithLook.error.code };
    const depthPixels = await decode(depth.value.png);
    const depthWireframePixels = await decode(depthWireframe.value.png);
    const depthWithLookPixels = await decode(depthWithLook.value.png);
    let depthDarkest = 255;
    let depthBrightest = 0;
    let depthWireframeDifferentPixels = 0;
    for (let i = 0; i < depthPixels.length; i += 4) {
      if (depthPixels[i] !== 0x30) {
        depthDarkest = Math.min(depthDarkest, depthPixels[i]!);
        depthBrightest = Math.max(depthBrightest, depthPixels[i]!);
      }
      if (depthPixels[i] !== depthWireframePixels[i]) depthWireframeDifferentPixels += 1;
    }
    const borderStats = async (plainAtlas: typeof grey, plainPixels: Uint8ClampedArray, extra: Parameters<typeof captureAtlas>[5]): Promise<TileBorderStats | undefined> => {
      const bordered = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx, {}, { ...extra, tileBorder: true });
      if (!bordered.ok || !plainAtlas.ok) return undefined;
      return compareBorder(plainPixels, await decode(bordered.value.png), plainAtlas.value.cameras, bordered.value.cameras, atlasPx);
    };
    const borderGrey = await borderStats(grey, greyPixels, {});
    const borderWireframe = await borderStats(wireframe, wireframePixels, { wireframe: true });
    const borderViewport = await borderStats(viewport, viewportPixels, { look: { scene, enter: () => () => undefined } });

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
      depthNonGreyPixels: countNonGrey(depthPixels),
      depthDarkest,
      depthBrightest,
      depthSameLayout: JSON.stringify(depth.value.cameras) === JSON.stringify(grey.value.cameras),
      depthWireframeDifferentPixels,
      depthIgnoredWithLook: countRed(depthWithLookPixels) === countRed(viewportPixels) && countNonGrey(depthWithLookPixels) === countNonGrey(viewportPixels),
      ...(borderGrey ? { borderGrey } : {}),
      ...(borderWireframe ? { borderWireframe } : {}),
      ...(borderViewport ? { borderViewport } : {}),
      events,
      abortedCode: aborted.ok ? 'none' : aborted.error.code,
      abortedEvents,
    };
  } finally {
    material.dispose();
    renderer.dispose();
  }
}

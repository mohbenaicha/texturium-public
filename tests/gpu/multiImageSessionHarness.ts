import { WebGLRenderer } from 'three';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import type { AtlasRecord } from '../../src/projection/engine/capture/captureTypes';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import { ensureUvs } from '../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../src/projection/engine/model/loadModel';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import type { SetImages } from '../../src/projection/engine/reproject/imageSource';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { sourceFromSetImages } from '../../src/projection/engine/reproject/imageSource';
import { uploadCoreAtlas } from '../../src/projection/engine/reproject/uploadCoreAtlas';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { ProjectionSession } from '../../src/projection/engine/ProjectionSession';
import type { ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';
import { sha256Hex } from './bakeHarness';
import { createSolidTileImage } from './solidTileImage';

const ATLAS_PX = 2048;
const BAKE_PX = 1024;
const AUX_COUNT = 8;
const MODEL_FILE = 'kroot_elder_1model.glb'; // a sphere needs no aux views, this model does
const DISABLED_LAYER = 5;
const PALETTE = [[220, 60, 60], [60, 200, 70], [60, 80, 220], [230, 210, 50], [200, 70, 200], [60, 210, 210], [250, 150, 20], [120, 120, 250]];
const MAGENTA = [255, 0, 255];

export interface MultiImageSummary {
  errorCode?: string;
  enabledLayers: boolean[];
  disabledActivateCode?: string;
  disabledResetCode?: string;
  disabledCoverageCode?: string;
  peakOpenBitmaps: number;
  openBitmapsAfterEntry: number;
  opensDuringEntry: number[];
  bakeBeforeRebuild: string;
  bakeAfterRebuild: string;
  enabledAfterRebuild: boolean[];
  debugProjectionOk?: boolean;
  bakeAfterUndo?: string;
  disposeDuringRebuildCode?: string;
  opensAfterDispose?: number;
  openBitmapsAfterDispose?: number;
  peakOpenBitmapsWithRebuild: number;
  bakeWithMagentaInDisabledSlot: string;
  unreadableImageCode?: string;
  unreadableImageMessage?: string;
  layerColours: (number[] | null)[]; // R21: per core layer, the dominant non-background colour read from the uploaded layer (null: none)
  disabledLayerAllZero: boolean; // R22: the layer of the camera with no image holds nothing
  phaseDuringContextLoss?: string;
  editCodeDuringContextLoss?: string;
  enabledAfterContextLoss: boolean[];
  disabledActivateCodeAfterContextLoss?: string;
  bakeAfterContextLoss: string;
  peakOpenBitmapsWithContextLoss: number;
  openBitmapsAfterContextLoss: number;
  steadyMiB: number; // R24: the ledger after entry, after a rebuild and after dispose
  afterRebuildMiB: number;
  afterDisposeMiB: number;
}

interface BuiltSet {
  model: LoadedModel;
  set: ProjectionSetRecord;
  blobs: Blob[];
}

// One standard capture split over three images: core cameras 0-2 on image 0, 3-4 on image 1, camera 5 on no image, the aux views on image 2.
async function buildSet(renderer: WebGLRenderer, magentaInDisabledSlot: boolean): Promise<BuiltSet | { errorCode: string }> {
  const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${MODEL_FILE}`)).arrayBuffer());
  if (!loaded.ok) return { errorCode: loaded.error.code };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { errorCode: unwrapped.error.code };
    model = unwrapped.value;
  }
  const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: AUX_COUNT, maxAux: 30, extraCandidates: false });
  if (!chosen.ok) return { errorCode: chosen.error.code };
  const captured = await captureAtlas(renderer, model, chosen.value, ATLAS_PX);
  if (!captured.ok) return { errorCode: captured.error.code };
  const { atlas, cameras } = captured.value;
  const groups = [[0, 1, 2], [3, 4], cameras.slice(6).map((_, i) => 6 + i)];
  const placed = (group: number[], kind: AtlasRecord['kind']): AtlasRecord => ({
    ...atlas,
    kind,
    cameraIds: group.map((i) => cameras[i]!.id),
    squarePx: group.map((i) => atlas.squarePx[atlas.cameraIds.indexOf(cameras[i]!.id)]!),
    droppedAuxIds: [],
  });
  const imageOf = (i: number): number | null => groups.findIndex((group) => group.includes(i)) < 0 ? null : groups.findIndex((group) => group.includes(i));
  const colour = (i: number): number[] => (i === DISABLED_LAYER && magentaInDisabledSlot ? MAGENTA : PALETTE[i] ?? [128, 128, 128]);
  const paintedGroups = [groups[0]!, [...groups[1]!, ...(magentaInDisabledSlot ? [DISABLED_LAYER] : [])], groups[2]!];
  const blobs = await Promise.all(paintedGroups.map((group) => createSolidTileImage(ATLAS_PX, group.map((i) => cameras[i]!), group.map(colour))));
  const set: ProjectionSetRecord = {
    id: 'set-1',
    atlases: [placed(groups[0]!, 'core'), placed(groups[1]!, 'core'), placed(groups[2]!, 'aux')],
    cameras: cameras.map((camera, i) => ({ ...camera, imageIndex: imageOf(i) })),
    layerValues: createDefaultLayerValues(),
  };
  return { model, set, blobs };
}

// Opens each image from its blob on demand and counts how many decoded bitmaps are open at once.
function countingImages(blobs: Blob[], tally: { open: number; peak: number; opens: number[] }, unreadable?: number): SetImages {
  return {
    sizes: blobs.map(() => ({ width: ATLAS_PX, height: ATLAS_PX })),
    async open(index) {
      tally.opens.push(index);
      if (index === unreadable) return { ok: false, error: { code: 'image-unreadable', message: 'The file is gone.' } };
      const bitmap = await createImageBitmap(blobs[index]!);
      tally.open++;
      tally.peak = Math.max(tally.peak, tally.open);
      const close = bitmap.close.bind(bitmap);
      bitmap.close = () => {
        tally.open--;
        close();
      };
      return { ok: true, value: bitmap };
    },
  };
}

// The most common colour of a layer that is neither transparent nor the snapshot background (0x303030): the colour of the tile drawn into it.
function dominantColour(pixels: Uint8Array): number[] | null {
  const counts = new Map<number, number>();
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3] === 0) continue;
    if (pixels[at] === 0x30 && pixels[at + 1] === 0x30 && pixels[at + 2] === 0x30) continue;
    const key = (pixels[at]! << 16) | (pixels[at + 1]! << 8) | pixels[at + 2]!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [key, count] of counts) if (best === null || count > counts.get(best)!) best = key;
  return best === null ? null : [(best >> 16) & 255, (best >> 8) & 255, best & 255];
}

async function bakeHash(session: ProjectionSession): Promise<string> {
  const baked = await session.bake({ sizePx: BAKE_PX });
  return baked.ok ? sha256Hex(baked.value.pixels) : `error:${baked.error.code}`;
}

// Custom R21-R24: a set of three images (two core, one aux) with one disabled core camera.
export async function multiImageSessionFixture(): Promise<MultiImageSummary> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const empty: MultiImageSummary = { enabledLayers: [], peakOpenBitmaps: 0, openBitmapsAfterEntry: 0, opensDuringEntry: [], bakeBeforeRebuild: '', bakeAfterRebuild: '', enabledAfterRebuild: [], peakOpenBitmapsWithRebuild: 0, bakeWithMagentaInDisabledSlot: '', layerColours: [], disabledLayerAllZero: false, enabledAfterContextLoss: [], bakeAfterContextLoss: '', peakOpenBitmapsWithContextLoss: 0, openBitmapsAfterContextLoss: 0, steadyMiB: 0, afterRebuildMiB: 0, afterDisposeMiB: -1 };
  try {
    const built = await buildSet(renderer, false);
    if ('errorCode' in built) return { ...empty, errorCode: built.errorCode };
    const { model, set, blobs } = built;
    const tally = { open: 0, peak: 0, opens: [] as number[] };
    const opened = await createSession(renderer, model, set, countingImages(blobs, tally), []);
    if (!opened.ok) return { ...empty, errorCode: opened.error.code };
    const session = opened.value;
    const summary: MultiImageSummary = { ...empty, enabledLayers: [...session.getSnapshot().enabledLayers], peakOpenBitmaps: tally.peak, openBitmapsAfterEntry: tally.open, opensDuringEntry: [...tally.opens], steadyMiB: session.getSnapshot().memoryMiB };
    const activate = session.setLayerActive(DISABLED_LAYER, true);
    if (!activate.ok) summary.disabledActivateCode = activate.error.code;
    const reset = session.resetLayer(DISABLED_LAYER);
    if (!reset.ok) summary.disabledResetCode = reset.error.code;
    const coverage = session.layerCoverageMaterial(DISABLED_LAYER);
    if (!coverage.ok) summary.disabledCoverageCode = coverage.error.code;
    summary.bakeBeforeRebuild = await bakeHash(session);

    // R22: the debug projection and a stroke with undo work over the five enabled layers
    const debugOn = session.setDebugProjection(true);
    const debugOff = session.setDebugProjection(false);
    summary.debugProjectionOk = debugOn.ok && debugOff.ok;
    [0, 1, 2, 3, 4].forEach((layer) => session.setLayerActive(layer, true));
    session.beginStroke();
    session.stamp({ point: [model.bounds.center.x, model.bounds.center.y, model.bounds.center.z + model.bounds.radius], radiusWorld: model.bounds.radius, hardness: 1, strength: 0.8, op: 'add' });
    session.endStroke();
    session.undo();
    summary.bakeAfterUndo = await bakeHash(session);
    [0, 1, 2, 3, 4].forEach((layer) => session.setLayerActive(layer, false));

    const rebuilt = await session.rebuild();
    if (!rebuilt.ok) summary.errorCode = rebuilt.error.code;
    summary.enabledAfterRebuild = [...session.getSnapshot().enabledLayers];
    summary.bakeAfterRebuild = await bakeHash(session);
    summary.afterRebuildMiB = session.getSnapshot().memoryMiB;
    summary.peakOpenBitmapsWithRebuild = tally.peak;

    // R22: a real context loss and restore, then the rebuild the app makes: the camera with no image stays disabled and the bake is unchanged
    const canvas = renderer.domElement;
    const lost = new Promise<void>((resolve) => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }));
    const restored = new Promise<void>((resolve) => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }));
    const loseContext = renderer.getContext().getExtension('WEBGL_lose_context')!;
    loseContext.loseContext();
    await lost;
    await new Promise<void>((resolve) => setTimeout(resolve, 0)); // let the lost event finish dispatching: the browser allows a restore only after that
    summary.phaseDuringContextLoss = session.getSnapshot().phase;
    const editDuringLoss = session.setLayerActive(0, true);
    if (!editDuringLoss.ok) summary.editCodeDuringContextLoss = editDuringLoss.error.code;
    loseContext.restoreContext();
    await restored;
    const rebuiltAfterLoss = await session.rebuild();
    if (!rebuiltAfterLoss.ok) summary.errorCode = rebuiltAfterLoss.error.code;
    summary.enabledAfterContextLoss = [...session.getSnapshot().enabledLayers];
    const activateAfterLoss = session.setLayerActive(DISABLED_LAYER, true);
    if (!activateAfterLoss.ok) summary.disabledActivateCodeAfterContextLoss = activateAfterLoss.error.code;
    summary.bakeAfterContextLoss = await bakeHash(session);
    summary.peakOpenBitmapsWithContextLoss = tally.peak;
    summary.openBitmapsAfterContextLoss = tally.open;

    // R21: each core layer holds the colour of the image its camera names (the layers as uploaded, read before they are drawn)
    const layers = await uploadCoreAtlas(sourceFromSetImages(countingImages(blobs, { open: 0, peak: 0, opens: [] })), set.cameras, set.atlases, new AllocationLedger());
    if (layers.ok) {
      const data = layers.value.image.data as Uint8Array;
      const layerBytes = layers.value.image.width * layers.value.image.height * 4;
      summary.layerColours = Array.from({ length: 6 }, (_, layer) => dominantColour(data.subarray(layer * layerBytes, (layer + 1) * layerBytes)));
      summary.disabledLayerAllZero = data.subarray(DISABLED_LAYER * layerBytes, (DISABLED_LAYER + 1) * layerBytes).every((byte) => byte === 0);
      layers.value.dispose();
    }

    // R24: dispose() during a rebuild cancels it, so no further image is opened and none stays open
    const opensBefore = tally.opens.length;
    const pending = session.rebuild();
    session.dispose();
    const cancelled = await pending;
    summary.disposeDuringRebuildCode = cancelled.ok ? 'ok' : cancelled.error.code;
    summary.opensAfterDispose = tally.opens.length - opensBefore;
    summary.openBitmapsAfterDispose = tally.open;
    summary.afterDisposeMiB = session.getSnapshot().memoryMiB;

    const withMagenta = await buildSet(renderer, true);
    if ('errorCode' in withMagenta) return { ...summary, errorCode: withMagenta.errorCode };
    const second = await createSession(renderer, withMagenta.model, withMagenta.set, countingImages(withMagenta.blobs, { open: 0, peak: 0, opens: [] }), []);
    if (second.ok) {
      summary.bakeWithMagentaInDisabledSlot = await bakeHash(second.value);
      second.value.dispose();
    }

    const missing = await createSession(renderer, model, set, countingImages(blobs, { open: 0, peak: 0, opens: [] }, 1), []);
    if (!missing.ok) {
      summary.unreadableImageCode = missing.error.code;
      summary.unreadableImageMessage = missing.error.message;
    } else {
      missing.value.dispose();
    }
    return summary;
  } finally {
    renderer.dispose();
  }
}

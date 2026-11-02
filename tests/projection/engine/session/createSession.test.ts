// @vitest-environment jsdom
import { BufferAttribute, BufferGeometry, type WebGLRenderer } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasRecord, CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import type { SetImages } from '../../../../src/projection/engine/reproject/imageSource';
import { createSession } from '../../../../src/projection/engine/session/createSession';
import type { ProjectionSetRecord } from '../../../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues } from '../../../../src/projection/engine/weights/layerValues';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const SIDE = 64;

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  result.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  result.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return result;
}

// The renderer of the fake GPU plus what the session itself asks of it: a canvas to hear the context loss on, and a texture limit.
function fakeGpuRenderer(): { renderer: WebGLRenderer; canvas: HTMLCanvasElement } {
  const canvas = document.createElement('canvas');
  const { renderer } = createFakeRenderer();
  Object.assign(renderer, { domElement: canvas, capabilities: { maxTextureSize: 8192 }, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0 });
  return { renderer, canvas };
}

function placed(id: string, role: 'core' | 'aux', imageIndex: number | null): CameraRecord {
  return { ...createCameraRecord(id, role), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex };
}

const atlasOf = (kind: AtlasRecord['kind'], cameraIds: string[]): AtlasRecord => ({
  canvas: { width: SIDE, height: SIDE },
  kind,
  cameraIds,
  squarePx: cameraIds.map(() => 32),
  layout: 'trimmed',
  shrinkShare: 0,
  droppedAuxIds: [],
});

// An opener that says which image is open at any moment, so a test can say "one at a time" and "all closed".
function countingImages(count: number): { images: SetImages; tally: { open: number; peak: number; opens: number[] } } {
  const tally = { open: 0, peak: 0, opens: [] as number[] };
  const images: SetImages = {
    sizes: Array.from({ length: count }, () => ({ width: SIDE, height: SIDE })),
    open: async (index) => {
      tally.opens.push(index);
      tally.open += 1;
      tally.peak = Math.max(tally.peak, tally.open);
      return { ok: true, value: { width: SIDE, height: SIDE, close: () => void (tally.open -= 1) } as unknown as ImageBitmap };
    },
  };
  return { images, tally };
}

const model = (): LoadedModel => ({ geometry: geometry() }) as unknown as LoadedModel;

beforeEach(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          fillStyle: '',
          fillRect: () => undefined,
          drawImage: () => undefined,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        };
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createSession with several images (custom R22, R23, R24)', () => {
  // Core cameras 0-4 on image 0, core camera 5 on no image, two aux views on image 1 (the aux sheet).
  function auxAndUnassignedSet(): ProjectionSetRecord {
    const cameras = [
      ...[0, 1, 2, 3, 4].map((i) => placed(`camera-${i}`, 'core', 0)),
      placed('camera-5', 'core', null),
      placed('camera-6', 'aux', 1),
      placed('camera-7', 'aux', 1),
    ];
    return {
      id: 'set-1',
      atlases: [atlasOf('core', ['camera-0', 'camera-1', 'camera-2', 'camera-3', 'camera-4']), atlasOf('aux', ['camera-6', 'camera-7'])],
      cameras,
      layerValues: createDefaultLayerValues(),
    };
  }

  it('custom R23 an aux image together with an unassigned core camera: the core image then the aux image are read, and the layer stays disabled', async () => {
    const { renderer } = fakeGpuRenderer();
    const { images, tally } = countingImages(2);
    const opened = await createSession(renderer, model(), auxAndUnassignedSet(), images, []);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const session = opened.value;
    expect(session.getSnapshot().enabledLayers).toEqual([true, true, true, true, true, false]);
    expect(tally.opens).toEqual([0, 1]); // the core image for the six layers, then the aux image for both aux views, each opened once
    expect(tally.peak).toBe(1);
    expect(tally.open).toBe(0);
    expect(session.setLayerActive(5, true).ok).toBe(false);
    expect(session.setLayerActive(0, true).ok).toBe(true);
    session.dispose();
  });

  it('custom R23 a set without an aux sheet opens only its core image and has no aux views to read', async () => {
    const { renderer } = fakeGpuRenderer();
    const { images, tally } = countingImages(1);
    const set: ProjectionSetRecord = {
      id: 'set-1',
      atlases: [atlasOf('core', ['camera-0', 'camera-1', 'camera-2', 'camera-3', 'camera-4', 'camera-5'])],
      cameras: [0, 1, 2, 3, 4, 5].map((i) => placed(`camera-${i}`, 'core', 0)),
      layerValues: createDefaultLayerValues(),
    };
    const opened = await createSession(renderer, model(), set, images, []);
    expect(opened.ok).toBe(true);
    expect(tally.opens).toEqual([0]);
    if (opened.ok) opened.value.dispose();
  });

  it('custom R22 the unassigned core camera stays disabled after the rebuild that follows a context loss', async () => {
    const { renderer, canvas } = fakeGpuRenderer();
    const { images, tally } = countingImages(2);
    const opened = await createSession(renderer, model(), auxAndUnassignedSet(), images, []);
    if (!opened.ok) throw new Error('entry failed');
    const session = opened.value;
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(session.getSnapshot().phase).toBe('rebuilding');
    expect(session.setLayerActive(0, true).ok).toBe(false); // every edit is refused while the session waits for the rebuild
    const rebuilt = await session.rebuild();
    expect(rebuilt.ok).toBe(true);
    expect(session.getSnapshot().phase).toBe('ready');
    expect(session.getSnapshot().enabledLayers).toEqual([true, true, true, true, true, false]);
    expect(session.setLayerActive(5, true).ok).toBe(false);
    expect(tally.opens).toEqual([0, 1, 0, 1]); // the images are read again from the opener
    expect(tally.peak).toBe(1);
    session.dispose();
  });

  // Seven images: each core camera on its own image, the aux views on the seventh (the memory ledger of the test plan).
  function sevenImageSet(): ProjectionSetRecord {
    const cameras = [...[0, 1, 2, 3, 4, 5].map((i) => placed(`camera-${i}`, 'core', i)), placed('camera-6', 'aux', 6)];
    return {
      id: 'set-1',
      atlases: [...[0, 1, 2, 3, 4, 5].map((i) => atlasOf('core', [`camera-${i}`])), atlasOf('aux', ['camera-6'])],
      cameras,
      layerValues: createDefaultLayerValues(),
    };
  }

  it('custom R24 a seven-image set is entered one decoded image at a time, in order, with the aux image last, and all are closed', async () => {
    const { renderer } = fakeGpuRenderer();
    const { images, tally } = countingImages(7);
    const opened = await createSession(renderer, model(), sevenImageSet(), images, []);
    expect(opened.ok).toBe(true);
    expect(tally.opens).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(tally.peak).toBe(1);
    expect(tally.open).toBe(0);
    if (opened.ok) {
      expect(opened.value.getSnapshot().enabledLayers).toEqual([true, true, true, true, true, true]);
      opened.value.dispose();
    }
  });

  it('custom R24 a rebuild of the seven-image set decodes the images again, still one at a time, and holds none afterwards', async () => {
    const { renderer, canvas } = fakeGpuRenderer();
    const { images, tally } = countingImages(7);
    const opened = await createSession(renderer, model(), sevenImageSet(), images, []);
    if (!opened.ok) throw new Error('entry failed');
    canvas.dispatchEvent(new Event('webglcontextlost'));
    const rebuilt = await opened.value.rebuild();
    expect(rebuilt.ok).toBe(true);
    expect(tally.opens).toEqual([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6]);
    expect(tally.peak).toBe(1);
    expect(tally.open).toBe(0);
    opened.value.dispose();
  });

  it('custom R24 a missing image file ends the entry with image-unreadable naming the image, and the images opened before it are closed', async () => {
    const { renderer } = fakeGpuRenderer();
    const { images, tally } = countingImages(7);
    const failing: SetImages = { sizes: images.sizes, open: (index) => (index === 3 ? Promise.resolve({ ok: false, error: { code: 'internal', message: 'gone' } }) : images.open(index)) };
    const opened = await createSession(renderer, model(), sevenImageSet(), failing, []);
    expect(!opened.ok && [opened.error.code, opened.error.message]).toEqual(['image-unreadable', "The set's image 4 could not be read."]);
    expect(tally.open).toBe(0);
  });
});

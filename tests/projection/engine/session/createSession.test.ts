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

describe('createSession for a mask set (mask-mode R2, R3, R9, R10)', () => {
  const picture = (side: number): ImageBitmap => ({ width: side, height: side, close: () => undefined }) as unknown as ImageBitmap;
  const kindSet = (kind?: 'albedo' | 'mask'): ProjectionSetRecord => ({
    id: 'set-1',
    ...(kind ? { kind } : {}),
    ...(kind === 'mask' ? { palette: [{ hex: '#FF0000' }, { hex: '#00FF00' }] } : {}),
    atlases: [atlasOf('core', ['camera-0', 'camera-1', 'camera-2', 'camera-3', 'camera-4', 'camera-5'])],
    cameras: [0, 1, 2, 3, 4, 5].map((i) => placed(`camera-${i}`, 'core', 0)),
    layerValues: createDefaultLayerValues(),
  });
  const open = async (set: ProjectionSetRecord, underlay?: ImageBitmap) => {
    const { renderer } = fakeGpuRenderer();
    const { images } = countingImages(1);
    const opened = await createSession(renderer, model(), set, images, [], {}, underlay ? { underlay } : {});
    if (!opened.ok) throw new Error('entry failed');
    return opened.value;
  };

  it('mask-mode R2 the snapshot names the kind, one active layer allowed and the underlay', async () => {
    const session = await open(kindSet('mask'), picture(256));
    expect(session.getSnapshot()).toMatchObject({ kind: 'mask', maxActiveLayers: 1, underlay: true, maskOpacity: 1 });
    session.dispose();
  });

  it('mask-mode R2 a set without a kind reads as an albedo set: six active layers, no underlay', async () => {
    const session = await open(kindSet(), picture(256));
    expect(session.getSnapshot()).toMatchObject({ kind: 'albedo', maxActiveLayers: 6, underlay: false });
    expect(session.setMaskOpacity(0.3).ok).toBe(true);
    expect(session.getSnapshot().maskOpacity).toBe(1);
    session.dispose();
  });

  it('mask-mode R2 activating layers keeps exactly one active in a mask set, and many in an albedo set', async () => {
    const mask = await open(kindSet('mask'));
    mask.setLayerActive(1, true);
    mask.setLayerActive(3, true);
    expect(mask.getSnapshot().activeLayers).toEqual([false, false, false, true, false, false]);
    mask.dispose();
    const albedo = await open(kindSet('albedo'));
    albedo.setLayerActive(1, true);
    albedo.setLayerActive(3, true);
    expect(albedo.getSnapshot().activeLayers).toEqual([false, true, false, true, false, false]);
    albedo.dispose();
  });

  it('mask-mode R9 the opacity is clamped, published, and does nothing without an underlay picture', async () => {
    const without = await open(kindSet('mask'));
    expect(without.getSnapshot().underlay).toBe(false);
    without.setMaskOpacity(0.2);
    expect(without.getSnapshot().maskOpacity).toBe(1);
    without.dispose();
    const session = await open(kindSet('mask'), picture(256));
    session.setMaskOpacity(0.25);
    expect(session.getSnapshot().maskOpacity).toBe(0.25);
    session.setMaskOpacity(7);
    expect(session.getSnapshot().maskOpacity).toBe(1);
    session.setMaskOpacity(-1);
    expect(session.getSnapshot().maskOpacity).toBe(0);
    session.dispose();
  });

  it('mask-mode R9 the opacity never enters the exported state', async () => {
    const session = await open(kindSet('mask'), picture(256));
    const before = JSON.stringify(session.exportState());
    session.setMaskOpacity(0.1);
    expect(JSON.stringify(session.exportState())).toBe(before);
    session.dispose();
  });

  it('mask-mode R9 an underlay picture too large for the GPU keeps the opacity control off', async () => {
    const session = await open(kindSet('mask'), picture(9000));
    expect(session.getSnapshot().underlay).toBe(false);
    session.dispose();
  });
});

describe('createSession max projection angle (engine R55)', () => {
  const angleSet = (maxAngleDeg?: number): ProjectionSetRecord => ({
    id: 'set-1',
    atlases: [atlasOf('core', ['camera-0', 'camera-1', 'camera-2', 'camera-3', 'camera-4', 'camera-5'])],
    cameras: [0, 1, 2, 3, 4, 5].map((i) => placed(`camera-${i}`, 'core', 0)),
    layerValues: createDefaultLayerValues(),
    ...(maxAngleDeg === undefined ? {} : { maxAngleDeg }),
  });
  const open = async (set: ProjectionSetRecord) => {
    const { renderer, canvas } = fakeGpuRenderer();
    const { images } = countingImages(1);
    const opened = await createSession(renderer, model(), set, images, []);
    if (!opened.ok) throw new Error('entry failed');
    return { session: opened.value, canvas };
  };
  const cutOf = (session: Awaited<ReturnType<typeof open>>['session']): number => session.liveBlendMaterial.uniforms.uCutCos!.value as number;
  const cosine = (degrees: number): number => Math.cos((degrees * Math.PI) / 180);

  it('engine R55 a set with no stored angle opens at 90 degrees: the plain facing test, and nothing to save', async () => {
    const { session } = await open(angleSet());
    expect(session.getSnapshot().maxAngleDeg).toBe(90);
    expect(cutOf(session)).toBe(0);
    const exported = session.exportState();
    expect(exported.ok && exported.value.maxAngleDeg).toBeUndefined();
    session.dispose();
  });

  it('engine R55 a stored angle is applied on entry and is not reported again as a change', async () => {
    const { session } = await open(angleSet(60));
    expect(session.getSnapshot().maxAngleDeg).toBe(60);
    expect(cutOf(session)).toBeCloseTo(0.5, 12);
    const exported = session.exportState();
    expect(exported.ok && exported.value.maxAngleDeg).toBeUndefined();
    session.dispose();
  });

  it('engine R55 setting the angle moves the live material, the layer coverage flash and the snapshot with one write', async () => {
    const { session } = await open(angleSet());
    const seen: number[] = [];
    session.on('state-changed', (snapshot) => seen.push(snapshot.maxAngleDeg));
    const coverage = session.layerCoverageMaterial(0);
    expect(session.setMaxAngle(45).ok).toBe(true);
    expect(cutOf(session)).toBeCloseTo(cosine(45), 12);
    expect(coverage.ok && coverage.value.uniforms.uCutCos).toBe(session.liveBlendMaterial.uniforms.uCutCos);
    expect(session.getSnapshot().maxAngleDeg).toBe(45);
    await vi.waitFor(() => expect(seen).toEqual([45])); // state-changed goes out on the next animation frame
    session.dispose();
  });

  it('engine R55 the export reports a changed angle once, like a changed brush tile', async () => {
    const { session } = await open(angleSet());
    session.setMaxAngle(45);
    const first = session.exportState();
    expect(first.ok && first.value.maxAngleDeg).toBe(45);
    const second = session.exportState();
    expect(second.ok && second.value.maxAngleDeg).toBeUndefined();
    session.setMaxAngle(90);
    const back = session.exportState();
    expect(back.ok && back.value.maxAngleDeg).toBe(90);
    session.dispose();
  });

  it('engine R55 an angle outside 10..90 is clamped, a non-finite one is ignored, and setting the same angle again publishes nothing', async () => {
    const { session } = await open(angleSet());
    session.setMaxAngle(3);
    expect(session.getSnapshot().maxAngleDeg).toBe(10);
    session.setMaxAngle(500);
    expect(session.getSnapshot().maxAngleDeg).toBe(90);
    session.setMaxAngle(40);
    const revision = session.weightRevision;
    expect(session.setMaxAngle(Number.NaN).ok).toBe(true);
    expect(session.setMaxAngle(40).ok).toBe(true);
    expect(session.weightRevision).toBe(revision); // neither call changed anything
    expect(session.getSnapshot().maxAngleDeg).toBe(40);
    session.dispose();
  });

  it('engine R55 changing the angle is not an undo step and leaves the layer values alone, but it makes a held weight preview stale', async () => {
    const { session } = await open(angleSet());
    const before = session.getSnapshot().layerValues;
    const revision = session.weightRevision;
    session.setMaxAngle(30);
    expect(session.getSnapshot().canUndo).toBe(false);
    expect(session.getSnapshot().layerValues).toEqual(before);
    expect(session.weightRevision).toBe(revision + 1);
    session.dispose();
  });

  it('engine R55 the angle stays across a rebuild after context loss and still reaches the rebuilt materials', async () => {
    const { session, canvas } = await open(angleSet(60));
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(session.setMaxAngle(20).ok).toBe(false); // refused while the session waits for the rebuild
    expect((await session.rebuild()).ok).toBe(true);
    expect(session.getSnapshot().maxAngleDeg).toBe(60);
    expect(cutOf(session)).toBeCloseTo(0.5, 12);
    session.setMaxAngle(30);
    const coverage = session.layerCoverageMaterial(1);
    expect(coverage.ok && coverage.value.uniforms.uCutCos!.value).toBeCloseTo(cosine(30), 12);
    session.dispose();
  });
});

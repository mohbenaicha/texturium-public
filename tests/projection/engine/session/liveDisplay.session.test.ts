// @vitest-environment jsdom
import { BufferAttribute, BufferGeometry, type WebGLRenderer } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import type { ProjectionSession } from '../../../../src/projection/engine/ProjectionSession';
import type { BakeOptions } from '../../../../src/projection/engine/reproject/bakeTexture';
import type { SetImages } from '../../../../src/projection/engine/reproject/imageSource';
import { createSession } from '../../../../src/projection/engine/session/createSession';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';
import { createDefaultLayerValues } from '../../../../src/projection/engine/weights/layerValues';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

// What the session shows for looking at only (debug view, existing view, underlay, coverage, weight preview), through the public
// session: its snapshots, what it frees and in which order, and what a bake is given.

const fake = vi.hoisted(() => ({
  log: [] as string[],
  gpus: [] as { core: { depth: unknown } }[],
  debugCores: [] as unknown[],
  debugs: 0,
  failBuild: false,
  failResample: false,
  bakes: [] as { sizePx: number; options: BakeOptions }[],
}));

vi.mock('../../../../src/projection/engine/session/buildSessionResources', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/session/buildSessionResources')>();
  return {
    buildSessionGpu: async (...args: Parameters<typeof real.buildSessionGpu>) => {
      if (fake.failBuild) {
        fake.log.push('build gpu failed');
        return { ok: false as const, error: { code: 'internal' as const, message: 'no memory' } };
      }
      const built = await real.buildSessionGpu(...args);
      if (!built.ok) return built;
      const number = fake.gpus.push(built.value);
      fake.log.push(`build gpu ${number}`);
      const dispose = built.value.dispose;
      built.value.dispose = () => {
        fake.log.push(`dispose gpu ${number}`);
        dispose();
      };
      return built;
    },
    createOrRefreshLiveMaterial: (...args: Parameters<typeof real.createOrRefreshLiveMaterial>) => {
      fake.log.push(args[1] ? 'refresh live material' : 'create live material');
      return real.createOrRefreshLiveMaterial(...args);
    },
  };
});

vi.mock('../../../../src/projection/engine/reproject/debugProjection', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/reproject/debugProjection')>();
  return {
    buildDebugProjection: (...args: Parameters<typeof real.buildDebugProjection>) => {
      const built = real.buildDebugProjection(...args);
      if (!built.ok) return built;
      const number = (fake.debugs += 1);
      fake.debugCores.push(args[2]);
      fake.log.push(`build debug ${number}`);
      const dispose = built.value.dispose;
      built.value.dispose = () => {
        fake.log.push(`dispose debug ${number}`);
        dispose();
      };
      return built;
    },
  };
});

vi.mock('../../../../src/projection/engine/reproject/layerCoverageMaterial', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/reproject/layerCoverageMaterial')>();
  return {
    LayerCoverageMaterials: class extends real.LayerCoverageMaterials {
      override refresh(...args: Parameters<InstanceType<typeof real.LayerCoverageMaterials>['refresh']>): void {
        fake.log.push('refresh coverage materials');
        super.refresh(...args);
      }
    },
  };
});

vi.mock('../../../../src/projection/engine/session/maskUnderlay', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/session/maskUnderlay')>();
  return {
    ...real,
    trackUnderlay: (...args: Parameters<typeof real.trackUnderlay>) => {
      fake.log.push('track underlay');
      real.trackUnderlay(...args);
    },
  };
});

vi.mock('../../../../src/projection/engine/session/resampleStart', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/session/resampleStart')>();
  return {
    resampleStart: (...args: Parameters<typeof real.resampleStart>) => {
      if (fake.failResample) throw new Error('no room for the resample');
      return real.resampleStart(...args);
    },
  };
});

vi.mock('../../../../src/projection/engine/reproject/bakeTexture', () => ({
  bakeTexture: (...args: unknown[]) => {
    fake.bakes.push({ sizePx: args[5] as number, options: args[10] as BakeOptions });
    return { ok: true, value: { pixels: new Uint8ClampedArray(4), sizePx: args[5], fillStats: {}, touched: new Uint8Array(1) } };
  },
}));

const MIB = 1024 * 1024;
const SIDE = 64;

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  result.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  result.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return result;
}

const placed = (id: string, role: 'core' | 'aux'): CameraRecord => ({ ...createCameraRecord(id, role), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: 0 });
const ids = [0, 1, 2, 3, 4, 5, 6].map((i) => `camera-${i}`);
const atlas: AtlasRecord = { canvas: { width: SIDE, height: SIDE }, kind: 'core', cameraIds: ids, squarePx: ids.map(() => 32), layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] };
const images: SetImages = { sizes: [{ width: SIDE, height: SIDE }], open: async () => ({ ok: true, value: { width: SIDE, height: SIDE, close: () => undefined } as unknown as ImageBitmap }) };
const picture = (side: number) => ({ width: side, height: side, close: vi.fn() });

async function enter(kind: 'albedo' | 'mask', underlay?: ReturnType<typeof picture>): Promise<{ session: ProjectionSession; canvas: HTMLCanvasElement }> {
  const canvas = document.createElement('canvas');
  const { renderer } = createFakeRenderer();
  Object.assign(renderer, { domElement: canvas, capabilities: { maxTextureSize: 8192 }, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0 });
  const opened = await createSession(
    renderer as WebGLRenderer,
    { geometry: geometry() } as unknown as LoadedModel,
    {
      id: 'set-1',
      kind,
      ...(kind === 'mask' ? { palette: [{ hex: '#FF0000' }] } : {}),
      atlases: [atlas],
      cameras: ids.map((id, i) => placed(id, i < 6 ? 'core' : 'aux')),
      layerValues: createDefaultLayerValues(),
    },
    images,
    [],
    {},
    underlay ? { underlay: underlay as unknown as ImageBitmap } : {},
  );
  if (!opened.ok) throw new Error(opened.error.message);
  return { session: opened.value, canvas };
}

const loseContext = (canvas: HTMLCanvasElement): void => void canvas.dispatchEvent(new Event('webglcontextlost'));

const shown = (session: ProjectionSession) => {
  const { phase, debugOn, existingOn, existingAvailable, underlay, memoryMiB } = session.getSnapshot();
  return { phase, debugOn, existingOn, existingAvailable, underlay, memoryMiB };
};

let bitmaps: { close: ReturnType<typeof vi.fn> }[];

beforeEach(() => {
  Object.assign(fake, { debugs: 0, failBuild: false, failResample: false });
  fake.log.length = 0;
  fake.gpus.length = 0;
  fake.debugCores.length = 0;
  fake.bakes.length = 0;
  bitmaps = [];
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal('createImageBitmap', (source: { width: number; height: number }) => {
    const bitmap = { width: source.width, height: source.height, close: vi.fn() };
    bitmaps.push(bitmap);
    return Promise.resolve(bitmap);
  });
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { fillStyle: '', fillRect: () => undefined, drawImage: () => undefined, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
      }
    },
  );
  const clear = AllocationLedger.prototype.clear;
  vi.spyOn(AllocationLedger.prototype, 'clear').mockImplementation(function (this: AllocationLedger) {
    fake.log.push('ledger clear');
    clear.call(this);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the snapshots of what the session shows', () => {
  it('engine R32 R35 R38 R57 debug, the existing view, a rebuild and dispose publish this sequence', async () => {
    const { session, canvas } = await enter('albedo');
    const entry = session.getSnapshot().memoryMiB;
    const start = { phase: 'ready', debugOn: false, existingOn: false, existingAvailable: false, underlay: false, memoryMiB: entry };
    const startMiB = (4 * 4 * 4) / MIB;
    expect(shown(session)).toEqual(start);

    expect(session.setStart({ width: 4, height: 4, data: new Uint8ClampedArray(64) }).ok).toBe(true);
    expect(shown(session)).toEqual({ ...start, existingAvailable: true });
    expect(session.setExistingView(true).ok).toBe(true);
    expect(shown(session)).toEqual({ ...start, existingAvailable: true, existingOn: true, memoryMiB: entry + startMiB });
    expect(session.displayMaterial).toBe(session.liveBlendMaterial);

    expect(session.setDebugProjection(true).ok).toBe(true);
    const debugged = { ...start, existingAvailable: true, debugOn: true, memoryMiB: entry + startMiB + 1 };
    expect(shown(session)).toEqual(debugged);
    expect(session.displayMaterial).not.toBe(session.liveBlendMaterial);

    const held = session.getSnapshot();
    expect(session.setExistingView(true).ok).toBe(true); // refused while the debug view is on
    expect(session.getSnapshot()).toBe(held);

    expect(session.setDebugProjection(false).ok).toBe(true);
    expect(shown(session)).toEqual({ ...start, existingAvailable: true, memoryMiB: entry + startMiB });
    expect(session.displayMaterial).toBe(session.liveBlendMaterial);
    expect(session.setExistingView(true).ok).toBe(true);
    expect(session.setDebugProjection(true).ok).toBe(true);

    loseContext(canvas);
    expect(shown(session)).toEqual({ ...debugged, phase: 'rebuilding' });
    expect((await session.rebuild()).ok).toBe(true);
    expect(shown(session)).toEqual({ ...debugged, memoryMiB: entry + 1 }); // bug B1 stays: the start texture is not counted again

    session.dispose();
    expect(shown(session)).toEqual({ ...debugged, phase: 'disposed', debugOn: false, memoryMiB: 0 });
  });

  it('mask-mode R9 engine R34 R35 the underlay is counted, survives a rebuild and is closed once by dispose', async () => {
    const underlay = picture(512);
    const { session, canvas } = await enter('mask', underlay);
    const entry = session.getSnapshot().memoryMiB;
    expect(shown(session)).toEqual({ phase: 'ready', debugOn: false, existingOn: false, existingAvailable: false, underlay: true, memoryMiB: entry });
    expect(session.setMaskOpacity(0.5).ok).toBe(true);
    expect(session.liveBlendMaterial.uniforms.uMaskOpacity!.value).toBe(0.5);
    expect(session.setExistingLabels({ labels: new Uint8Array(16), palette: [{ label: 0, hex: '#FF0000' }] }).ok).toBe(true);
    expect(session.setExistingView(true).ok).toBe(true);
    expect(shown(session)).toMatchObject({ existingOn: true, existingAvailable: true, memoryMiB: entry + 16 / MIB });

    const texture = session.liveBlendMaterial.uniforms.uUnderlay!.value;
    loseContext(canvas);
    expect((await session.rebuild()).ok).toBe(true);
    expect(session.getSnapshot().memoryMiB).toBe(entry);
    expect(session.liveBlendMaterial.uniforms.uUnderlay!.value).toBe(texture);
    expect(session.liveBlendMaterial.uniforms.uMaskOpacity!.value).toBe(0.5);
    expect(underlay.close).not.toHaveBeenCalled();

    session.dispose();
    session.dispose();
    expect(underlay.close).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().memoryMiB).toBe(0);
  });

  it('engine R33 R55 the cached coverage mask is closed once, by a new angle or by dispose, and a rebuild keeps it', async () => {
    const { session, canvas } = await enter('albedo');
    await session.coverageMask(64);
    const [cached, copy] = bitmaps;
    loseContext(canvas);
    await session.rebuild();
    await session.coverageMask(64);
    expect(bitmaps).toHaveLength(3); // only one more copy: the cached mask was not made again
    session.setMaxAngle(45);
    await vi.waitFor(() => expect(cached!.close).toHaveBeenCalledTimes(1));
    await session.coverageMask(64);
    const again = bitmaps[3]!;
    session.dispose();
    session.dispose();
    await vi.waitFor(() => expect(again.close).toHaveBeenCalledTimes(1));
    expect(cached!.close).toHaveBeenCalledTimes(1);
    expect(copy!.close).not.toHaveBeenCalled(); // the caller's copies are the caller's
  });

  it('engine R32 R38 R54 R55 what is shown after a rebuild is made from the rebuilt GPU set', async () => {
    const { session, canvas } = await enter('albedo');
    const flash = session.layerCoverageMaterial(0);
    if (!flash.ok) throw new Error('no flash');
    expect((await session.layerWeightPreview(0, 16)).ok).toBe(true);
    session.setDebugProjection(true);
    loseContext(canvas);
    await session.rebuild();
    const [first, second] = fake.gpus;
    expect(fake.debugCores).toEqual([first!.core, second!.core]);
    expect(flash.value.uniforms.uDepth!.value).toBe(second!.core.depth);
    session.setMaxAngle(45);
    expect(fake.debugCores).toEqual([first!.core, second!.core, second!.core]);
    session.setDebugProjection(false);
    session.setDebugProjection(true);
    expect(fake.debugCores.at(-1)).toBe(second!.core);
    const later = session.layerCoverageMaterial(1);
    expect(later.ok && later.value.uniforms.uDepth!.value).toBe(second!.core.depth);
    session.dispose();
  });
});

describe('the order in which the display and the GPU set are freed and made again (engine R34 R38)', () => {
  it('engine R34 dispose releases the debug view, then the GPU set, then clears the ledger', async () => {
    const { session } = await enter('mask', picture(256));
    expect(fake.log).toEqual(['build gpu 1', 'create live material', 'track underlay']);
    session.setDebugProjection(true);
    fake.log.length = 0;
    session.dispose();
    expect(fake.log).toEqual(['dispose debug 1', 'dispose gpu 1', 'ledger clear', 'ledger clear']);
  });

  it('engine R38 a rebuild frees in that order, then refreshes the live material, the underlay entry, the coverage materials and the debug view', async () => {
    const { session, canvas } = await enter('mask', picture(256));
    session.setDebugProjection(true);
    fake.log.length = 0;
    loseContext(canvas);
    expect(fake.log).toEqual([]);
    expect((await session.rebuild()).ok).toBe(true);
    expect(fake.log).toEqual([
      'dispose debug 1',
      'dispose gpu 1',
      'ledger clear',
      'build gpu 2',
      'refresh live material',
      'track underlay',
      'refresh coverage materials',
      'dispose debug 1',
      'build debug 2',
    ]);
    fake.log.length = 0;
    session.dispose();
    expect(fake.log).toEqual(['dispose debug 2', 'dispose gpu 2', 'ledger clear', 'ledger clear']);
  });

  it('engine R38 after a failed rebuild nothing is freed a second time, by a retry or by dispose', async () => {
    const { session, canvas } = await enter('albedo');
    session.setDebugProjection(true);
    fake.log.length = 0;
    loseContext(canvas);
    fake.failBuild = true;
    expect((await session.rebuild()).ok).toBe(false);
    expect((await session.rebuild()).ok).toBe(false);
    expect(fake.log).toEqual(['dispose debug 1', 'dispose gpu 1', 'ledger clear', 'build gpu failed', 'build gpu failed']);
    fake.log.length = 0;
    session.dispose();
    expect(fake.log).toEqual(['ledger clear']);
  });
});

describe('what a bake of the session starts from (engine R56)', () => {
  const START = new Uint8ClampedArray(4 * 4 * 4).map((_, k) => k);

  it('TestR10_upscale_the_replacement_images_reach_the_resident_set', async () => {
    const { session } = await enter('albedo');
    const bake = vi.spyOn(ResidentGpuSet.prototype, 'bake').mockResolvedValue({ ok: true, value: {} } as never);
    const images = { sizes: [], open: vi.fn() } as unknown as SetImages;
    await session.bake({ sizePx: 4, images });
    expect(bake.mock.calls[0]![3]).toMatchObject({ images });
    bake.mockRestore();
    session.dispose();
  });

  it("engine R56 a bake at the start's own size is given the resident start itself", async () => {
    const { session } = await enter('albedo');
    session.setStart({ width: 4, height: 4, data: START });
    expect((await session.bake({ sizePx: 4 })).ok).toBe(true);
    expect(fake.bakes.at(-1)!.options.start).toBe(START);
    expect(session.getSnapshot().phase).toBe('ready');
    session.dispose();
  });

  it('engine R56 a bake at another size is given a resampled start of that size, and with no start it is given none', async () => {
    const { session } = await enter('albedo');
    await session.bake({ sizePx: 4 });
    expect('start' in fake.bakes.at(-1)!.options).toBe(false);
    session.setStart({ width: 4, height: 4, data: START });
    await session.bake({ sizePx: 8, fill: true });
    const { options } = fake.bakes.at(-1)!;
    expect(options.start).toHaveLength(8 * 8 * 4);
    expect(options.start).not.toBe(START);
    expect(options.fill).toBe(true);
    session.dispose();
  });

  it('engine R56 a start that cannot be resampled fails the bake as internal and leaves the session ready', async () => {
    const { session } = await enter('albedo');
    session.setStart({ width: 4, height: 4, data: START });
    fake.failResample = true;
    const baked = await session.bake({ sizePx: 8 });
    expect(!baked.ok && [baked.error.code, baked.error.message]).toEqual(['internal', 'The bake failed.']);
    expect(fake.bakes).toEqual([]);
    expect(session.getSnapshot().phase).toBe('ready');
    session.dispose();
  });
});

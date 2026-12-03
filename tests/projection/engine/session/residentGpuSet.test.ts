import { ShaderMaterial, type BufferGeometry, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { AtlasRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { SET_KIND_POLICY } from '../../../../src/projection/engine/session/setPolicy';
import { LiveDisplay } from '../../../../src/projection/engine/session/liveDisplay';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';
import type { SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';

const build = vi.hoisted(() => ({ next: undefined as undefined | (() => Promise<unknown>) }));

vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({
  buildSessionGpu: () => build.next?.(),
  createOrRefreshLiveMaterial: (_gpu: unknown, existing?: ShaderMaterial) => existing ?? new ShaderMaterial({ uniforms: { uUnderlay: { value: null }, uMaskOpacity: { value: 1 }, uExistingMode: { value: 0 }, uExisting: { value: null }, uExistingLabels: { value: null }, uExistingPalette: { value: [] } } }),
}));

// What the bake gets is what these tests look at; the bake itself is tested in bakeTexture.test.ts and the GPU specs.
const baked = vi.hoisted(() => ({ calls: [] as { sizePx: number; options: { fill?: boolean; start?: Uint8ClampedArray; hiddenTexels?: Uint8Array | null } }[] }));
vi.mock('../../../../src/projection/engine/reproject/bakeTexture', () => ({
  bakeTexture: async (...args: unknown[]) => {
    baked.calls.push({ sizePx: args[5] as number, options: args[10] as never });
    return { ok: true, value: { pixels: new Uint8ClampedArray(4), sizePx: args[5], fillStats: {}, touched: new Uint8Array(1) } };
  },
}));

// The release passes draw on the GPU; here only when they are warmed matters.
const warmed = vi.hoisted(() => ({ brushes: [] as unknown[] }));
vi.mock('../../../../src/projection/engine/weights/releaseDrag', () => ({
  releaseDrag: () => {},
  warmReleaseDrag: (_renderer: unknown, brush: unknown) => void warmed.brushes.push(brush),
}));

// The coverage materials need real core textures; what they do is tested in layerCoverageMaterial.test.ts.
vi.mock('../../../../src/projection/engine/reproject/layerCoverageMaterial', () => ({
  LayerCoverageMaterials: class {
    refresh(): void {}
    dispose(): void {}
  },
}));

function fakeGpu(name: string, log: string[]): SessionGpu {
  return { dispose: () => void log.push(`dispose ${name}`), overlap: [], core: {}, brush: {}, aux: { target: { texture: {} } } } as unknown as SessionGpu;
}

function newSet(ledger: AllocationLedger, log: string[]): ResidentGpuSet {
  return new ResidentGpuSet({
    policy: SET_KIND_POLICY.albedo,
    renderer: {} as WebGLRenderer,
    geometry: {} as BufferGeometry,
    cameras: [],
    atlases: [{} as AtlasRecord],
    images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap),
    gpu: fakeGpu('first', log),
    ledger,
    cutCos: { value: 0 },
  });
}

// The display over the set holds the start image a bake reads (R56).
function newDisplay(set: ResidentGpuSet, ledger: AllocationLedger): LiveDisplay {
  return new LiveDisplay(set, { renderer: {} as WebGLRenderer, geometry: {} as BufferGeometry, cameras: [], ledger, cutCos: { value: 0 } });
}

const MIB = 1024 * 1024;

describe('ResidentGpuSet', () => {
  it('engine R68 a level set compiles its release programs when it gets its GPU set, an older set never', () => {
    const make = (levelRule: boolean) => {
      const gpu = fakeGpu('first', []);
      const set = new ResidentGpuSet({
        policy: { ...SET_KIND_POLICY.albedo, levelRule },
        renderer: {} as WebGLRenderer,
        geometry: {} as BufferGeometry,
        cameras: [],
        atlases: [{} as AtlasRecord],
        images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap),
        gpu,
        ledger: new AllocationLedger(),
        cutCos: { value: 0 },
      });
      return { set, gpu };
    };
    warmed.brushes.length = 0;
    make(false);
    expect(warmed.brushes).toEqual([]);
    const { set, gpu } = make(true);
    expect(warmed.brushes).toEqual([gpu.brush]);
    const next = fakeGpu('second', []);
    set.adopt(next); // new maps after a rebuild
    expect(warmed.brushes).toEqual([gpu.brush, next.brush]);
  });

  let log: string[];
  let ledger: AllocationLedger;

  beforeEach(() => {
    log = [];
    ledger = new AllocationLedger();
    build.next = undefined;
  });

  it('engine R38 a rebuild frees the first set once, and adopt makes the replacement the one that dispose frees', async () => {
    const set = newSet(ledger, log);
    build.next = () => Promise.resolve({ ok: true, value: fakeGpu('second', log) });
    const built = await set.buildReplacement([], {});
    expect(log).toEqual(['dispose first']);
    if (!built.ok) throw new Error('build failed');
    set.adopt(built.value);
    set.dispose();
    expect(log).toEqual(['dispose first', 'dispose second']);
  });

  describe('what the bake starts from (engine R56)', () => {
    const START_4 = new Uint8ClampedArray(4 * 4 * 4).map((_, k) => k);

    it('engine R56 a bake at the start\'s own size reads the resident start itself: no copy (R36)', async () => {
      const set = newSet(ledger, log);
      const display = newDisplay(set, ledger);
      display.setStart(START_4, 4);
      await set.bake([0.5], 4, {}, {}, display.startAtSize(4) ?? undefined);
      expect(baked.calls.at(-1)!.options.start).toBe(START_4);
    });

    it('engine R56 a bake at another size reads a resampled start of that size, and the resident one is left as it was', async () => {
      const set = newSet(ledger, log);
      const display = newDisplay(set, ledger);
      display.setStart(START_4, 4);
      await set.bake([0.5], 8, {}, {}, display.startAtSize(8) ?? undefined);
      const start = baked.calls.at(-1)!.options.start!;
      expect(start).toHaveLength(8 * 8 * 4);
      expect(start).not.toBe(START_4);
      expect([...START_4]).toEqual([...new Uint8ClampedArray(64).map((_, k) => k)]);
    });

    it('engine R56 with no start the bake gets none (it then starts from opaque black), also after the start was cleared', async () => {
      const set = newSet(ledger, log);
      const display = newDisplay(set, ledger);
      await set.bake([0.5], 4, {}, {}, display.startAtSize(4) ?? undefined);
      expect(baked.calls.at(-1)!.options.start).toBeUndefined();
      display.setStart(START_4, 4);
      display.setStart(null, 0);
      await set.bake([0.5], 4, {}, {}, display.startAtSize(4) ?? undefined);
      expect(baked.calls.at(-1)!.options.start).toBeUndefined();
    });

    it('engine R18 R56 the fill switch and the hidden-texel mask reach the bake as given, and are absent when not given', async () => {
      const set = newSet(ledger, log);
      const hidden = new Uint8Array(16).fill(1);
      await set.bake([0.5], 4, {}, { fill: true, hiddenTexels: hidden });
      expect(baked.calls.at(-1)!.options).toMatchObject({ fill: true, hiddenTexels: hidden });
      await set.bake([0.5], 4, {}, { fill: false });
      expect(baked.calls.at(-1)!.options.fill).toBe(false);
      expect(baked.calls.at(-1)!.options.hiddenTexels).toBeUndefined();
      await set.bake([0.5], 4, {});
      expect('fill' in baked.calls.at(-1)!.options).toBe(false); // the engine's own default (off) applies
    });

    it('engine R56 the start survives a rebuild after context loss, and is gone after dispose (released at exit, R35)', async () => {
      const set = newSet(ledger, log);
      const display = newDisplay(set, ledger);
      display.setStart(START_4, 4);
      build.next = () => Promise.resolve({ ok: true, value: fakeGpu('second', log) });
      const built = await set.buildReplacement([], {});
      if (!built.ok) throw new Error('build failed');
      set.adopt(built.value);
      await set.bake([0.5], 4, {}, {}, display.startAtSize(4) ?? undefined);
      expect(baked.calls.at(-1)!.options.start).toBe(START_4);
      set.dispose();
      display.dispose();
      expect(display.existingAvailable).toBe(false);
    });
  });

  it('engine R38 a failed build leaves the old set freed, and dispose does not free it again', async () => {
    const set = newSet(ledger, log);
    build.next = () => Promise.resolve({ ok: false, error: { code: 'internal', message: 'no memory' } });
    const built = await set.buildReplacement([], {});
    expect(built.ok).toBe(false);
    set.dispose();
    expect(log).toEqual(['dispose first']);
  });

  it('engine R34 dispose twice frees the set once', () => {
    const set = newSet(ledger, log);
    set.dispose();
    set.dispose();
    expect(log).toEqual(['dispose first']);
  });

  it('engine R34 dispose while a rebuild is building leaves the ledger at zero, even though the replacement recorded allocations', async () => {
    const set = newSet(ledger, log);
    let finish: (value: unknown) => void = () => undefined;
    build.next = () => new Promise((resolve) => {
      ledger.trackBytes('replacement', MIB);
      finish = resolve;
    });
    const pending = set.buildReplacement([], {});
    expect(ledger.totalMiB).toBeGreaterThan(0);
    set.dispose();
    expect(set.memoryMiB).toBe(0);
    finish({ ok: true, value: fakeGpu('second', log) });
    await pending;
  });
});

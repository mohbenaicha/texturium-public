import { ShaderMaterial, type BufferGeometry, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { AtlasRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { SET_KIND_POLICY } from '../../../../src/projection/engine/session/setPolicy';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';
import type { SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';

const build = vi.hoisted(() => ({ next: undefined as undefined | (() => Promise<unknown>) }));

vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({
  buildSessionGpu: () => build.next?.(),
  createOrRefreshLiveMaterial: (_gpu: unknown, existing?: ShaderMaterial) => existing ?? new ShaderMaterial({ uniforms: { uUnderlay: { value: null }, uMaskOpacity: { value: 1 } } }),
}));

// The coverage materials need real core textures; what they do is tested in layerCoverageMaterial.test.ts.
vi.mock('../../../../src/projection/engine/reproject/layerCoverageMaterial', () => ({
  LayerCoverageMaterials: class {
    refresh(): void {}
    dispose(): void {}
  },
}));

function fakeGpu(name: string, log: string[]): SessionGpu {
  return { dispose: () => void log.push(`dispose ${name}`), overlap: [] } as unknown as SessionGpu;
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

const MIB = 1024 * 1024;

describe('ResidentGpuSet', () => {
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

  describe('the underlay of a mask set (mask-mode R9)', () => {
    const picture = (side: number): ImageBitmap => ({ width: side, height: side, close: () => undefined }) as unknown as ImageBitmap;
    const maskSet = (): ResidentGpuSet =>
      new ResidentGpuSet({
        policy: SET_KIND_POLICY.mask,
        renderer: { capabilities: { maxTextureSize: 4096 } } as unknown as WebGLRenderer,
        geometry: {} as BufferGeometry,
        cameras: [],
        atlases: [{} as AtlasRecord],
        images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap),
        gpu: fakeGpu('first', log),
        ledger,
        cutCos: { value: 0 },
      });

    it('mask-mode R9 an underlay is bound to the live material, counted in the ledger and released with the set', () => {
      const set = maskSet();
      expect(set.hasUnderlay).toBe(false);
      expect(set.setUnderlay(picture(1024))).toBe(true);
      expect(set.hasUnderlay).toBe(true);
      expect(set.liveMaterial.uniforms.uUnderlay!.value).not.toBeNull();
      expect(ledger.entries().map((entry) => entry.name)).toContain('mask underlay');
      set.dispose();
      expect(set.hasUnderlay).toBe(false);
      expect(ledger.entries()).toHaveLength(0);
    });

    it('mask-mode R9 a picture the GPU cannot hold is refused and the opacity control stays off', () => {
      const set = maskSet();
      expect(set.setUnderlay(picture(8192))).toBe(false);
      expect(set.hasUnderlay).toBe(false);
      set.setMaskOpacity(0.2);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(1);
    });

    it('mask-mode R9 the set owns the picture it is given: it closes it when it refuses it and when it is disposed', () => {
      const refused = { width: 8192, height: 8192, close: vi.fn() } as unknown as ImageBitmap;
      const kept = { width: 512, height: 512, close: vi.fn() } as unknown as ImageBitmap;
      const set = maskSet();
      expect(set.setUnderlay(refused)).toBe(false);
      expect(refused.close).toHaveBeenCalledTimes(1);
      expect(set.setUnderlay(kept)).toBe(true);
      expect(kept.close).not.toHaveBeenCalled();
      set.dispose();
      expect(kept.close).toHaveBeenCalledTimes(1);
    });

    it('mask-mode R9 the opacity reaches the live material only when there is an underlay', () => {
      const set = maskSet();
      set.setMaskOpacity(0.4);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(1);
      set.setUnderlay(picture(256));
      set.setMaskOpacity(0.4);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(0.4);
    });

    it('mask-mode R9 a rebuild after context loss counts the underlay in the ledger again', async () => {
      const set = maskSet();
      set.setUnderlay(picture(512));
      build.next = () => Promise.resolve({ ok: true, value: fakeGpu('second', log) });
      const built = await set.buildReplacement([], {});
      expect(ledger.entries()).toHaveLength(0); // the old set's ledger was cleared
      if (!built.ok) throw new Error('build failed');
      set.adopt(built.value);
      expect(ledger.entries().map((entry) => entry.name)).toEqual(['mask underlay']);
    });
  });
});

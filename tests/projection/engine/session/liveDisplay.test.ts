import { ShaderMaterial, type BufferGeometry, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { AtlasRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { LiveDisplay } from '../../../../src/projection/engine/session/liveDisplay';
import { SET_KIND_POLICY } from '../../../../src/projection/engine/session/setPolicy';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';
import type { SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';

const build = vi.hoisted(() => ({ next: undefined as undefined | (() => Promise<unknown>) }));

vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({
  buildSessionGpu: () => build.next?.(),
  createOrRefreshLiveMaterial: (_gpu: unknown, existing?: ShaderMaterial) => existing ?? new ShaderMaterial({ uniforms: { uUnderlay: { value: null }, uMaskOpacity: { value: 1 }, uExistingMode: { value: 0 }, uExisting: { value: null }, uExistingLabels: { value: null }, uExistingPalette: { value: [] } } }),
}));

// The debug view needs a real GPU (engine R32 is tested in the GPU specs); here it only has to build.
vi.mock('../../../../src/projection/engine/reproject/debugProjection', () => ({
  buildDebugProjection: () => ({ ok: true, value: { material: new ShaderMaterial(), dispose: () => undefined } }),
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

function newSet(ledger: AllocationLedger, log: string[], renderer: WebGLRenderer = {} as WebGLRenderer, policy = SET_KIND_POLICY.albedo): ResidentGpuSet {
  return new ResidentGpuSet({
    policy,
    renderer,
    geometry: {} as BufferGeometry,
    cameras: [],
    atlases: [{} as AtlasRecord],
    images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap),
    gpu: fakeGpu('first', log),
    ledger,
    cutCos: { value: 0 },
  });
}

function newDisplay(set: ResidentGpuSet, ledger: AllocationLedger, renderer: WebGLRenderer = {} as WebGLRenderer): LiveDisplay {
  return new LiveDisplay(set, { renderer, geometry: {} as BufferGeometry, cameras: [], ledger, cutCos: { value: 0 } });
}

describe('LiveDisplay', () => {
  let log: string[];
  let ledger: AllocationLedger;

  beforeEach(() => {
    log = [];
    ledger = new AllocationLedger();
    build.next = undefined;
  });

  it('engine R57 turning the debug view on switches the existing view off, and turning it off leaves it off', () => {
    const display = newDisplay(newSet(ledger, log), ledger);
    display.setStart(new Uint8ClampedArray(4 * 4 * 4), 4);
    display.setExistingView(true);
    expect(display.existingOn).toBe(true);
    expect(display.setDebug(true).ok).toBe(true);
    expect(display.debugOn).toBe(true);
    expect(display.existingOn).toBe(false);
    expect(display.setDebug(false).ok).toBe(true);
    expect(display.existingOn).toBe(false);
  });

  it('engine R57 the existing view stays on when the debug view was not turned on', () => {
    const display = newDisplay(newSet(ledger, log), ledger);
    display.setStart(new Uint8ClampedArray(4 * 4 * 4), 4);
    display.setExistingView(true);
    expect(display.setDebug(false).ok).toBe(true);
    expect(display.existingOn).toBe(true);
  });

  describe('the underlay of a mask set (mask-mode R9)', () => {
    const picture = (side: number): ImageBitmap => ({ width: side, height: side, close: () => undefined }) as unknown as ImageBitmap;
    const maskSet = (): { set: ResidentGpuSet; display: LiveDisplay } => {
      const renderer = { capabilities: { maxTextureSize: 4096 } } as unknown as WebGLRenderer;
      const set = newSet(ledger, log, renderer, SET_KIND_POLICY.mask);
      return { set, display: newDisplay(set, ledger, renderer) };
    };

    it('mask-mode R9 an underlay is bound to the live material, counted in the ledger and released with the set', () => {
      const { set, display } = maskSet();
      expect(display.hasUnderlay).toBe(false);
      expect(display.setUnderlay(picture(1024))).toBe(true);
      expect(display.hasUnderlay).toBe(true);
      expect(set.liveMaterial.uniforms.uUnderlay!.value).not.toBeNull();
      expect(ledger.entries().map((entry) => entry.name)).toContain('mask underlay');
      set.dispose();
      display.dispose();
      expect(display.hasUnderlay).toBe(false);
      expect(ledger.entries()).toHaveLength(0);
    });

    it('mask-mode R9 a picture the GPU cannot hold is refused and the opacity control stays off', () => {
      const { set, display } = maskSet();
      expect(display.setUnderlay(picture(8192))).toBe(false);
      expect(display.hasUnderlay).toBe(false);
      display.setMaskOpacity(0.2);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(1);
    });

    it('mask-mode R9 the set owns the picture it is given: it closes it when it refuses it and when it is disposed', () => {
      const refused = { width: 8192, height: 8192, close: vi.fn() } as unknown as ImageBitmap;
      const kept = { width: 512, height: 512, close: vi.fn() } as unknown as ImageBitmap;
      const { set, display } = maskSet();
      expect(display.setUnderlay(refused)).toBe(false);
      expect(refused.close).toHaveBeenCalledTimes(1);
      expect(display.setUnderlay(kept)).toBe(true);
      expect(kept.close).not.toHaveBeenCalled();
      set.dispose();
      display.dispose();
      expect(kept.close).toHaveBeenCalledTimes(1);
    });

    it('mask-mode R9 the opacity reaches the live material only when there is an underlay', () => {
      const { set, display } = maskSet();
      display.setMaskOpacity(0.4);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(1);
      display.setUnderlay(picture(256));
      display.setMaskOpacity(0.4);
      expect(set.liveMaterial.uniforms.uMaskOpacity!.value).toBe(0.4);
    });

    it('mask-mode R9 a rebuild after context loss counts the underlay in the ledger again', async () => {
      const { set, display } = maskSet();
      display.setUnderlay(picture(512));
      build.next = () => Promise.resolve({ ok: true, value: fakeGpu('second', log) });
      const built = await set.buildReplacement([], {});
      expect(ledger.entries()).toHaveLength(0); // the old set's ledger was cleared
      if (!built.ok) throw new Error('build failed');
      set.adopt(built.value);
      display.refreshAfterRebuild();
      expect(ledger.entries().map((entry) => entry.name)).toEqual(['mask underlay']);
    });
  });
});

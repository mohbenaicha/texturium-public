import { ShaderMaterial, type BufferGeometry, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { AtlasRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';
import type { SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';

const build = vi.hoisted(() => ({ next: undefined as undefined | (() => Promise<unknown>) }));

vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({
  buildSessionGpu: () => build.next?.(),
  createOrRefreshLiveMaterial: (_gpu: unknown, existing?: ShaderMaterial) => existing ?? new ShaderMaterial(),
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
    renderer: {} as WebGLRenderer,
    geometry: {} as BufferGeometry,
    cameras: [],
    atlases: [{} as AtlasRecord],
    images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap),
    gpu: fakeGpu('first', log),
    ledger,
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
});
